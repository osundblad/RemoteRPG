package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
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
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Per-map turn tracking: a counter, and who has acted in the current turn. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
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
        SessionInfo gmInfo = sessions.create(new CreateSessionRequest("Turns", "GM"));
        sessionId = gmInfo.sessionId();
        gm = new ParticipantPrincipal(gmInfo.participantId(), sessionId, Role.GM);
        mapId = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
        SessionInfo p = members.join(new JoinSessionRequest(gmInfo.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(p.participantId(), sessionId, Role.PLAYER);
        hero = tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.PC, "Hero", null, 35, 35,
                "#ff0000", player.participantId(), null)).token().id();
        orc = tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.NPC, "Orc", null, 105, 35,
                "#00ff00", null, null)).token().id();
    }

    private MapBoardDto map() {
        return snapshots.snapshot(gm, sessionId).maps().getFirst();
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
        assertThatThrownBy(() -> turnTracker.setActed(gm, sessionId, mapId, new SetActedCommand(orc, true)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("not tracked");
        assertThatThrownBy(() -> turnTracker.nextTurn(gm, sessionId, mapId))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("not tracked");
        assertThatThrownBy(() -> turnTracker.setTurnsEnabled(player, sessionId, mapId, new TurnsCommand(true)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");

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
        assertThatThrownBy(() -> turnTracker.nextTurn(player, sessionId, mapId))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void correctingTheCounterKeepsWhoActed() {
        enable();
        turnTracker.setActed(gm, sessionId, mapId, new SetActedCommand(orc, true));

        turnTracker.setTurn(gm, sessionId, mapId, new SetTurnCommand(5));

        assertThat(map().turn()).isEqualTo(5);
        assertThat(acted(orc)).isTrue();
        assertThatThrownBy(() -> turnTracker.setTurn(gm, sessionId, mapId, new SetTurnCommand(0)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("between 1");
        assertThatThrownBy(() -> turnTracker.setTurn(player, sessionId, mapId, new SetTurnCommand(3)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThat(map().turn()).isEqualTo(5);
    }

    @Test
    void aPlayerMarksOnlyTheTokensTheyControl() {
        enable();
        turnTracker.setActed(player, sessionId, mapId, new SetActedCommand(hero, true));
        assertThat(acted(hero)).isTrue();
        turnTracker.setActed(player, sessionId, mapId, new SetActedCommand(hero, false));
        assertThat(acted(hero)).isFalse();

        assertThatThrownBy(() -> turnTracker.setActed(player, sessionId, mapId, new SetActedCommand(orc, true)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("your own");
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
