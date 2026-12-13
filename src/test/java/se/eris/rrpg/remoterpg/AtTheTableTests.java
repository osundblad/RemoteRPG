package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AwayCommand;
import se.eris.rrpg.remoterpg.dto.BoardSnapshot;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.HandCommand;
import se.eris.rrpg.remoterpg.dto.LowerHandCommand;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RollCommand;
import se.eris.rrpg.remoterpg.dto.SafetyCardCommand;
import se.eris.rrpg.remoterpg.dto.SafetyCardDto;
import se.eris.rrpg.remoterpg.dto.SafetyCardGotCommand;
import se.eris.rrpg.remoterpg.dto.SafetyCardKind;
import se.eris.rrpg.remoterpg.dto.SettingsChange;
import se.eris.rrpg.remoterpg.dto.TableSignalsDto;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSettings;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TableSignals;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;
import se.eris.rrpg.remoterpg.ws.BoardMessageController;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * The people at the table, through the board's commands: raised hands, Away and the safety card, as the players and
 * the GM get them on the board they load and over the topics; Away ending when its person does something at the table.
 */
@ApplicationTest
class AtTheTableTests {

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    BoardMessageController controller;
    @Autowired
    TableSignals signals;
    @Autowired
    TokenCommands tokens;
    @Autowired
    BoardSettings boardSettings;
    @Autowired
    BrokerMessageRecorder broker;

    UUID sessionId;
    UUID mapId;
    ParticipantPrincipal gm;
    ParticipantPrincipal gwen;

    @BeforeEach
    void setUp() {
        TestCampaign made = TestCampaign.create(sessions, members, snapshots, "At the table", "Gwen");
        sessionId = made.sessionId();
        mapId = made.mapId();
        gm = made.gm();
        gwen = made.player();
    }

    private void away() {
        controller.setAway(sessionId, new AwayCommand(true), gwen);
        assertThat(signals.isAway(sessionId, gwen.participantId())).isTrue();
    }

    private boolean isAway() {
        return signals.isAway(sessionId, gwen.participantId());
    }

    @Nested
    class Away {

        @Test
        void rollingEndsAway() {
            away();

            controller.roll(sessionId, new RollCommand("1d6", false, null, null, null, null, null), gwen);

            assertThat(isAway()).isFalse();
        }

        @Test
        void movingATokenEndsAway_onceTheMoveIsDone() {
            UUID hero = tokens.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.PC, "Hero", null, 105, 105,
                    "#aa0000", gwen.participantId(), null)).token().id();
            away();

            controller.moveToken(sessionId, mapId, new MoveTokenCommand(hero, 140, 105, null, false), "tab", gwen);
            assertThat(isAway()).isTrue();

            controller.moveToken(sessionId, mapId, new MoveTokenCommand(hero, 175, 105, null, true), "tab", gwen);
            assertThat(isAway()).isFalse();
        }

        @Test
        void sayingSoEndsAway() {
            away();

            controller.setAway(sessionId, new AwayCommand(false), gwen);

            assertThat(isAway()).isFalse();
        }
    }

    @Test
    void handsGoUpAndDown_andEverybodyIsTold() {
        try (BrokerMessageRecorder.Watch players = broker.watch(BoardEventPublisher.playersTopic(sessionId))) {
            controller.raiseHand(sessionId, new HandCommand(true), gwen);
            controller.raiseHand(sessionId, new HandCommand(true), gm);
            controller.lowerHand(sessionId, new LowerHandCommand(gwen.participantId()), gm);

            assertThat(board(snapshots, gwen, sessionId).signals().hands()).containsExactly(gm.participantId());
            controller.lowerHand(sessionId, new LowerHandCommand(null), gm);
            assertThat(players.payloads()).hasSize(4).allSatisfy(json -> assertThat(json).contains("SIGNALS_CHANGED"));
        }
        assertThat(board(snapshots, gwen, sessionId).signals()).isEqualTo(TableSignalsDto.NONE);
    }

    @Test
    void theBoardLoadedTellsWhoIsAway_andWhoseHandsAreUp() {
        controller.raiseHand(sessionId, new HandCommand(true), gwen);
        controller.setAway(sessionId, new AwayCommand(true), gm);

        BoardSnapshot board = board(snapshots, gwen, sessionId);

        assertThat(board.signals()).isEqualTo(new TableSignalsDto(List.of(gm.participantId()),
                List.of(gwen.participantId())));
    }

    @Nested
    class SafetyCard {

        /** Everybody gets it, the players over their topic too, and nothing in it says who played it. */
        @Test
        void aCardReachesEverybody_withoutAName() {
            try (BrokerMessageRecorder.Watch players = broker.watch(BoardEventPublisher.playersTopic(sessionId));
                 BrokerMessageRecorder.Watch gms = broker.watch(BoardEventPublisher.gmTopic(sessionId))) {
                controller.playSafetyCard(sessionId, new SafetyCardCommand(SafetyCardKind.SKIP), gwen);

                assertThat(players.payloads()).singleElement().satisfies(json -> assertThat(json)
                        .contains("SAFETY_CARD", "SKIP").doesNotContain(gwen.participantId().toString(), "Gwen"));
                assertThat(gms.payloads()).singleElement().satisfies(json -> assertThat(json)
                        .doesNotContain(gwen.participantId().toString(), "Gwen"));
            }
        }

        @Test
        void aGmLoadingTheBoardGetsTheCard_untilAGmGotIt() {
            controller.playSafetyCard(sessionId, new SafetyCardCommand(SafetyCardKind.PAUSE), gwen);
            List<SafetyCardDto> open = board(snapshots, gm, sessionId).safetyCards();
            assertThat(open).singleElement().extracting(SafetyCardDto::kind).isEqualTo(SafetyCardKind.PAUSE);
            assertThat(board(snapshots, gwen, sessionId).safetyCards()).isEqualTo(open);
            assertThat(board(snapshots, gm, sessionId, true).safetyCards()).as("the GM's player view").isEqualTo(open);

            try (BrokerMessageRecorder.Watch players = broker.watch(BoardEventPublisher.playersTopic(sessionId))) {
                controller.gotSafetyCard(sessionId, new SafetyCardGotCommand(open.getFirst().id()), gm);

                assertThat(players.payloads()).singleElement().satisfies(json -> assertThat(json)
                        .contains("SAFETY_CARD_DONE"));
            }
            assertThat(board(snapshots, gm, sessionId).safetyCards()).isEmpty();
        }

        @Test
        void aGmTurnsTheSafetyCardOff_andOnAgain() {
            BoardSettings settings = boardSettings;
            assertThat(board(snapshots, gwen, sessionId).settings().safetyCard()).isTrue();

            assertThat(settings.updateSettings(gm, sessionId,
                    new SettingsChange(null, null, null, null, null, null, false)).settings().safetyCard()).isFalse();
            controller.playSafetyCard(sessionId, new SafetyCardCommand(SafetyCardKind.SKIP), gwen);
            assertThat(board(snapshots, gm, sessionId).safetyCards()).isEmpty();
            assertThat(board(snapshots, gwen, sessionId).settings().safetyCard()).isFalse();

            settings.updateSettings(gm, sessionId, new SettingsChange(null, null, null, null, null, null, true));
            controller.playSafetyCard(sessionId, new SafetyCardCommand(SafetyCardKind.SKIP), gwen);
            assertThat(board(snapshots, gm, sessionId).safetyCards()).hasSize(1);
        }

        /** Other changes to the settings leave the safety card as it is. */
        @Test
        void changingAnotherSettingKeepsTheSafetyCard() {
            boardSettings.updateSettings(gm, sessionId, new SettingsChange(null, null, null, null, null, null, false));

            boardSettings.updateSettings(gm, sessionId, new SettingsChange(false, null, null, null));

            assertThat(board(snapshots, gm, sessionId).settings().safetyCard()).isFalse();
        }
    }
}
