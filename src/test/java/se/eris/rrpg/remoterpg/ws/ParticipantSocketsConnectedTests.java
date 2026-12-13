package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.WebSocketSession;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.HashMap;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * {@link ParticipantSockets#connected()}, which deploy.sh asks (through the management endpoint and connected.sh)
 * before it restarts the server: the participants with a connection open, their campaigns and their connections, as
 * connections open and close.
 */
class ParticipantSocketsConnectedTests {

    private static final UUID CAMPAIGN = UUID.randomUUID();
    private static final UUID OTHER_CAMPAIGN = UUID.randomUUID();

    private ParticipantSockets sockets;
    private WebSocketHandler handler;

    @BeforeEach
    void newSockets() {
        sockets = new ParticipantSockets(mock(ConnectionCheck.class), new WaitingFrames());
        handler = sockets.decorate(mock(WebSocketHandler.class));
    }

    @Test
    void nobodyIsConnectedAtFirst() {
        assertThat(sockets.connected()).isEqualTo(new ParticipantSockets.Connected(0, 0, 0));
    }

    @Test
    void countsParticipantsTheirCampaignsAndTheirConnections() throws Exception {
        UUID gm = UUID.randomUUID();
        open(gm, CAMPAIGN);
        open(gm, CAMPAIGN); // a second tab
        open(UUID.randomUUID(), CAMPAIGN);
        open(UUID.randomUUID(), OTHER_CAMPAIGN);

        assertThat(sockets.connected()).isEqualTo(new ParticipantSockets.Connected(3, 2, 4));
    }

    @Test
    void aClosedConnectionNoLongerCountsAndNorDoesItsParticipantOnceAllAreClosed() throws Exception {
        UUID player = UUID.randomUUID();
        WebSocketSession first = open(player, CAMPAIGN);
        WebSocketSession second = open(player, CAMPAIGN);

        handler.afterConnectionClosed(first, CloseStatus.NORMAL);
        assertThat(sockets.connected()).isEqualTo(new ParticipantSockets.Connected(1, 1, 1));

        handler.afterConnectionClosed(second, CloseStatus.GOING_AWAY);
        assertThat(sockets.connected()).isEqualTo(new ParticipantSockets.Connected(0, 0, 0));
    }

    @Test
    void aRefusedConnectionAndOnesClosedByTheServerDoNotCount() throws Exception {
        WebSocketSession anonymous = session(null);
        handler.afterConnectionEstablished(anonymous);
        UUID removed = UUID.randomUUID();
        open(removed, CAMPAIGN);

        sockets.close(removed);

        assertThat(sockets.connected()).isEqualTo(new ParticipantSockets.Connected(0, 0, 0));
    }

    private WebSocketSession open(UUID participant, UUID campaign) throws Exception {
        WebSocketSession session = session(new ParticipantPrincipal(participant, campaign, Role.PLAYER, false));
        handler.afterConnectionEstablished(session);
        return session;
    }

    private static WebSocketSession session(ParticipantPrincipal login) {
        WebSocketSession session = mock(WebSocketSession.class);
        when(session.getPrincipal()).thenReturn(login);
        when(session.getAttributes()).thenReturn(new HashMap<>());
        when(session.getId()).thenReturn(UUID.randomUUID().toString());
        return session;
    }
}
