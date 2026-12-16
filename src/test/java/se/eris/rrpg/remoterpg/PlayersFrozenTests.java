package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddObjectCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RemoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.SetTokenElevationCommand;
import se.eris.rrpg.remoterpg.dto.SetTokenLightCommand;
import se.eris.rrpg.remoterpg.dto.SettingsChange;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.UpdateTokenCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSettings;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.ObjectCommands;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.UndoService;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * The GM freezes the players (for a break, or between sessions): they then change nothing on the maps, whatever the
 * other rules allow, while the GM goes on as before.
 */
@ApplicationTest
class PlayersFrozenTests {

    private static final String FROZEN = "paused the players' moves";
    private static final Light TORCH = new Light(4, "#ffaa33", 1, true, true);

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    BoardSettings boardSettings;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    ObjectCommands objectCommands;
    @Autowired
    UndoService undoService;
    @Autowired
    ImageService images;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;
    UUID pc;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Frozen", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        player = campaign.player();
        mapId = campaign.mapId();
        pc = tokenCommands.addToken(gm, sessionId, mapId,
                Dtos.addToken(TokenType.PC, "Alice", null, 10, 10, "#ff0000", player.participantId(), null))
                .token().id();
    }

    private BoardEvent freeze(boolean frozen) {
        return boardSettings.updateSettings(gm, sessionId,
                new SettingsChange(null, null, null, null, null, null, null, frozen));
    }

    private TokenDto pcOf(ParticipantPrincipal who) {
        MapBoardDto map = board(snapshots, who, sessionId).maps().stream().filter(m -> m.id().equals(mapId))
                .findFirst().orElseThrow();
        return map.tokens().stream().filter(t -> t.id().equals(pc)).findFirst().orElseThrow();
    }

    @Test
    void playersAreNotFrozenToBeginWith() {
        assertThat(board(snapshots, player, sessionId).settings().playersFrozen()).isFalse();

        tokenCommands.moveToken(player, sessionId, mapId, Dtos.moveToken(pc, 20, 20, true));
    }

    @Test
    void onlyTheGmFreezesThePlayersAndEverybodyIsTold() {
        refused(() -> boardSettings.updateSettings(player, sessionId,
                new SettingsChange(null, null, null, null, null, null, null, true)), HttpStatus.FORBIDDEN,
                "Only the game master");

        BoardEvent event = freeze(true);

        assertThat(event.settings().playersFrozen()).isTrue();
        assertThat(board(snapshots, player, sessionId).settings().playersFrozen()).isTrue();
    }

    @Test
    void freezingKeepsTheOtherRules_soThawingGivesBackWhoMovesWhat() {
        boardSettings.updateSettings(gm, sessionId, Dtos.settings(false, true, false));

        BoardEvent frozen = freeze(true);
        assertThat(frozen.settings().playersMoveAnyPc()).isFalse();
        assertThat(frozen.settings().playersAddTokens()).isTrue();

        BoardEvent thawed = freeze(false);
        assertThat(thawed.settings().playersFrozen()).isFalse();
        assertThat(thawed.settings().playersMoveAnyPc()).isFalse();
        assertThat(thawed.settings().playersAddTokens()).isTrue();
    }

    @Nested
    class WhileFrozen {

        @BeforeEach
        void frozen() {
            tokenCommands.setLight(gm, sessionId, mapId, new SetTokenLightCommand(pc, TORCH));
            freeze(true);
        }

        @Test
        void aPlayerMovesNoPc_notEvenTheirOwnOrWithAllPcsAllowed_andNoDragStarts() {
            boardSettings.updateSettings(gm, sessionId, Dtos.settings(true, true, true));

            refused(() -> tokenCommands.moveToken(player, sessionId, mapId, Dtos.moveToken(pc, 20, 20, true)),
                    HttpStatus.FORBIDDEN, FROZEN);
            refused(() -> tokenCommands.moveToken(player, sessionId, mapId, Dtos.moveToken(pc, 20, 20, false)),
                    HttpStatus.FORBIDDEN, FROZEN);
            assertThat(pcOf(gm).x()).isEqualTo(10);
        }

        @Test
        void aPlayerTurnsNoPc() {
            refused(() -> tokenCommands.moveToken(player, sessionId, mapId,
                    new MoveTokenCommand(pc, 10, 10, 90.0, true)), HttpStatus.FORBIDDEN, FROZEN);
        }

        @Test
        void aPlayerLightsNoPc_norRelightsOne() {
            refused(() -> tokenCommands.setLight(player, sessionId, mapId,
                    new SetTokenLightCommand(pc, TORCH.withLit(false))), HttpStatus.FORBIDDEN, FROZEN);
            refused(() -> tokenCommands.relight(player, sessionId, pc), HttpStatus.FORBIDDEN, FROZEN);
            assertThat(pcOf(gm).light().lit()).isTrue();
        }

        @Test
        void aPlayerRaisesNoPc() {
            refused(() -> tokenCommands.setElevation(player, sessionId, mapId, new SetTokenElevationCommand(pc, 0)),
                    HttpStatus.FORBIDDEN, FROZEN);
        }

        @Test
        void aPlayerResizesNoPc_butStillRenamesTheirOwn() {
            refused(() -> tokenCommands.updateToken(player, sessionId, mapId,
                    new UpdateTokenCommand(pc, "Alice", "#ff0000", null, 2.0)), HttpStatus.FORBIDDEN, FROZEN);

            BoardEvent renamed = tokenCommands.updateToken(player, sessionId, mapId,
                    new UpdateTokenCommand(pc, "Alice the Bold", "#00ff00", null, null));
            assertThat(renamed.token().label()).isEqualTo("Alice the Bold");
            assertThat(renamed.token().size()).isEqualTo(1);
        }

        @Test
        void aPlayerAddsNoPc_andRemovesNone() {
            refused(() -> tokenCommands.addToken(player, sessionId, mapId,
                    Dtos.addToken(TokenType.PC, "Pip", null, 5, 5, "#123456", null, null)), HttpStatus.FORBIDDEN,
                    FROZEN);
            refused(() -> tokenCommands.removeToken(player, sessionId, mapId, Dtos.removeToken(pc)),
                    HttpStatus.FORBIDDEN, FROZEN);
        }

        @Test
        void aPlayerPutsBackNoPcWithUndo() {
            freeze(false);
            UUID undoId = UUID.randomUUID();
            tokenCommands.removeToken(player, sessionId, mapId, new RemoveTokenCommand(pc, undoId));
            freeze(true);

            refused(() -> undoService.restore(player, sessionId, new RestoreCommand(undoId)), HttpStatus.FORBIDDEN,
                    FROZEN);

            // Kept for later: once the players may move again, it comes back.
            freeze(false);
            undoService.restore(player, sessionId, new RestoreCommand(undoId));
            assertThat(pcOf(gm).id()).isEqualTo(pc);
        }

        @Test
        void aPlayerMovesNoObject_evenOneTheGmLetsThemMove() {
            UUID picture = images.store(gm, sessionId, TestImages.png("Table.png"), ImageType.OBJECT);
            UUID table = objectCommands.addObject(gm, sessionId, mapId,
                    new AddObjectCommand("Table", picture, 100, 100, 0.5, 1.33, false, null, null)).object().id();
            objectCommands.updateObject(gm, sessionId, mapId, Dtos.updateObject(table, "Table", picture, 0.5, 1.33,
                    true, true, false, false, null, null, null, null, null, null));

            refused(() -> objectCommands.moveObject(player, sessionId, mapId,
                    new MoveObjectCommand(table, 140, 100, 0, true)), HttpStatus.FORBIDDEN, FROZEN);

            freeze(false);
            objectCommands.moveObject(player, sessionId, mapId, new MoveObjectCommand(table, 140, 100, 0, true));
        }

        @Test
        void theGmStillDoesAll() {
            tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, 30, 30, 45.0, true));
            assertThat(pcOf(player).x()).isEqualTo(30);
            tokenCommands.setElevation(gm, sessionId, mapId, new SetTokenElevationCommand(pc, 10));
            tokenCommands.setLight(gm, sessionId, mapId, new SetTokenLightCommand(pc, TORCH.withLit(false)));
            tokenCommands.updateToken(gm, sessionId, mapId, new UpdateTokenCommand(pc, "Alice", "#ff0000", null, 2.0));

            TokenDto moved = pcOf(player);
            assertThat(moved.elevation()).isEqualTo(10);
            assertThat(moved.light().lit()).isFalse();
            assertThat(moved.size()).isEqualTo(2);
        }

        @Test
        void thawingLetsThePlayerMoveTheirPcAgain() {
            freeze(false);

            tokenCommands.moveToken(player, sessionId, mapId, Dtos.moveToken(pc, 20, 20, true));
            assertThat(pcOf(gm).x()).isEqualTo(20);
        }
    }
}
