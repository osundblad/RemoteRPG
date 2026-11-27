package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.SetActedCommand;
import se.eris.rrpg.remoterpg.dto.SetTurnCommand;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.TurnsCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.TurnTracker;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/** Per-map turn tracking: a counter, and who has acted in the current turn. */
@ApplicationTest
class TurnTests {

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    TurnTracker turnTracker;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;
    UUID hero;
    UUID orc;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Turns", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        mapId = campaign.mapId();
        player = campaign.player();
        hero = tokenCommands.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.PC, "Hero", null, 35, 35,
                "#ff0000", player.participantId(), null)).token().id();
        orc = tokenCommands.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.NPC, "Orc", null, 105, 35,
                "#00ff00", null, null)).token().id();
    }

    private MapBoardDto map() {
        return board(snapshots, gm, sessionId).maps().getFirst();
    }

    private boolean acted(UUID tokenId) {
        return map().tokens().stream().filter(t -> t.id().equals(tokenId)).findFirst().map(TokenDto::acted)
                .orElseThrow();
    }

    private void enable() {
        turnTracker.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(true));
    }

    @Test
    void turnsAreOffUntilTheGmTurnsThemOn() {
        assertThat(map().turnsEnabled()).isFalse();
        refused(() -> turnTracker.setActed(gm, sessionId, mapId, new SetActedCommand(orc, true)),
                HttpStatus.BAD_REQUEST, "not tracked");
        refused(() -> turnTracker.nextTurn(gm, sessionId, mapId), HttpStatus.BAD_REQUEST, "not tracked");
        refused(() -> turnTracker.setTurnsEnabled(player, sessionId, mapId, new TurnsCommand(true)),
                HttpStatus.FORBIDDEN, "Only the game master");

        enable();
        assertThat(map().turnsEnabled()).isTrue();
        assertThat(map().turn()).isEqualTo(1);
    }

    @Test
    void aNewTurnClearsWhoActedAndCountsOn() {
        enable();
        turnTracker.setActed(gm, sessionId, mapId, new SetActedCommand(orc, true));
        turnTracker.setActed(player, sessionId, mapId, new SetActedCommand(hero, true));
        assertThat(acted(orc)).isTrue();
        assertThat(acted(hero)).isTrue();

        List<BoardEvent> events = turnTracker.nextTurn(gm, sessionId, mapId);

        assertThat(events).extracting(BoardEvent::type)
                .containsExactly(EventType.MAP_UPDATED, EventType.TOKEN_UPDATED, EventType.TOKEN_UPDATED);
        assertThat(map().turn()).isEqualTo(2);
        assertThat(acted(orc)).isFalse();
        assertThat(acted(hero)).isFalse();
        refused(() -> turnTracker.nextTurn(player, sessionId, mapId), HttpStatus.FORBIDDEN, "Only the game master");
    }

    @Test
    void correctingTheCounterKeepsWhoActed() {
        enable();
        turnTracker.setActed(gm, sessionId, mapId, new SetActedCommand(orc, true));

        turnTracker.setTurn(gm, sessionId, mapId, new SetTurnCommand(5));

        assertThat(map().turn()).isEqualTo(5);
        assertThat(acted(orc)).isTrue();
        refused(() -> turnTracker.setTurn(gm, sessionId, mapId, new SetTurnCommand(0)),
                HttpStatus.BAD_REQUEST, "between 1");
        refused(() -> turnTracker.setTurn(player, sessionId, mapId, new SetTurnCommand(3)),
                HttpStatus.FORBIDDEN, "Only the game master");
        assertThat(map().turn()).isEqualTo(5);
    }

    @Test
    void aPlayerMarksOnlyTheTokensTheyControl() {
        enable();
        turnTracker.setActed(player, sessionId, mapId, new SetActedCommand(hero, true));
        assertThat(acted(hero)).isTrue();
        turnTracker.setActed(player, sessionId, mapId, new SetActedCommand(hero, false));
        assertThat(acted(hero)).isFalse();

        refused(() -> turnTracker.setActed(player, sessionId, mapId, new SetActedCommand(orc, true)),
                HttpStatus.FORBIDDEN, "your own");
        assertThat(acted(orc)).isFalse();
    }

    @Test
    void turningTurnsBackOnStartsOver() {
        enable();
        turnTracker.setActed(gm, sessionId, mapId, new SetActedCommand(orc, true));
        turnTracker.setTurn(gm, sessionId, mapId, new SetTurnCommand(7));
        turnTracker.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(false));
        assertThat(map().turnsEnabled()).isFalse();

        enable();

        assertThat(map().turn()).isEqualTo(1);
        assertThat(acted(orc)).isFalse();
    }
}
