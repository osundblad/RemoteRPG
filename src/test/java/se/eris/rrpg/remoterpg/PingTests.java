package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.PingCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Pointing at the map: anyone may ping a map they can see; only the GM pulls everybody's view along. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class PingTests {

    @Autowired
    SessionService sessions;
    @Autowired
    BoardService board;
    @Autowired
    MapService maps;
    @Autowired
    PlayerFilter filter;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;

    @BeforeEach
    void setUp() {
        SessionInfo gmInfo = sessions.create(new CreateSessionRequest("Ping campaign", "GM"));
        sessionId = gmInfo.sessionId();
        gm = new ParticipantPrincipal(gmInfo.participantId(), sessionId, Role.GM);
        mapId = sessions.snapshot(gm, sessionId).maps().getFirst().id();
        SessionInfo playerInfo = sessions.join(new JoinSessionRequest(gmInfo.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(playerInfo.participantId(), sessionId, Role.PLAYER);
    }

    @Test
    void anyoneCanPingAndEverybodyGetsIt() {
        BoardEvent ping = board.ping(player, sessionId, mapId, new PingCommand(120.4, 80));

        assertThat(ping.type()).isEqualTo(EventType.PING);
        assertThat(ping.mapId()).isEqualTo(mapId);
        assertThat(ping.ping().participantId()).isEqualTo(player.participantId());
        assertThat(ping.ping().x()).isEqualTo(120.4);
        assertThat(filter.forPlayers(ping)).isEqualTo(ping);
    }

    @Test
    void onlyTheGmPullsEverybodysView() {
        assertThat(board.ping(gm, sessionId, mapId, new PingCommand(1, 1, true)).ping().pull()).isTrue();
        assertThat(board.ping(gm, sessionId, mapId, new PingCommand(1, 1)).ping().pull()).isFalse();
        assertThat(board.ping(player, sessionId, mapId, new PingCommand(1, 1, true)).ping().pull()).isFalse();
    }

    @Test
    void pingsOnAHiddenMapStayWithTheGm() {
        UUID cellar = maps.addMap(gm, sessionId, new AddMapCommand("Cellar")).map().id();

        BoardEvent gmPing = board.ping(gm, sessionId, cellar, new PingCommand(5, 5));
        assertThat(filter.forPlayers(gmPing)).isNull();
        assertThatThrownBy(() -> board.ping(player, sessionId, cellar, new PingCommand(5, 5)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");
    }

    @Test
    void rejectsPingsOffTheBoard() {
        assertThatThrownBy(() -> board.ping(gm, sessionId, mapId, new PingCommand(Double.NaN, 0)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
    }
}
