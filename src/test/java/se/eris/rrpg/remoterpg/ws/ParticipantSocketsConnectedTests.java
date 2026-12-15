package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.WebSocketSession;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.HashMap;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * {@link ParticipantSockets#connected()}, which deploy.sh asks (through the management endpoint and connected.sh)
 * before it restarts the server: the participants with a connection open, their campaigns and their connections, as
 * connections open and close.
 */
class ParticipantSocketsConnectedTests {

    private static final UUID CAMPAIGN = UUID.randomUUID();
    private static final UUID OTHER_CAMPAIGN = UUID.randomUUID();

    private final ConnectionCheck check = mock(ConnectionCheck.class);
    private ParticipantSockets sockets;
    private WebSocketHandler handler;

    @BeforeEach
    void newSockets() {
        when(check.opening(any())).thenReturn(ConnectionCheck.Verdict.HOLDS);
        sockets = new ParticipantSockets(check, new WaitingFrames());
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

    /**
     * A connection is checked again once it is counted in, against how its participant is now: one whose login no
     * longer works (its user blocked since its handshake was checked, or the participant removed) or is a GM's of a
     * player now is closed at once, never handed on, and does not count.
     */
    @ParameterizedTest
    @EnumSource(value = ConnectionCheck.Verdict.class, names = {"GONE", "ENDED", "DEMOTED"})
    void aConnectionWhoseLoginNoLongerHoldsOnceCountedInIsClosedAtOnce(ConnectionCheck.Verdict verdict)
            throws Exception {
        WebSocketHandler inner = mock(WebSocketHandler.class);
        handler = sockets.decorate(inner);
        WebSocketSession late = session(new ParticipantPrincipal(UUID.randomUUID(), CAMPAIGN, Role.GM, false));
        when(check.opening(late.getPrincipal())).thenReturn(verdict);

        handler.afterConnectionEstablished(late);

        verify(late).close(verdict == ConnectionCheck.Verdict.DEMOTED ? ParticipantSockets.ROLE_CHANGED
                : ParticipantSockets.REMOVED);
        verify(inner, never()).afterConnectionEstablished(late);
        assertThat(sockets.connected()).isEqualTo(new ParticipantSockets.Connected(0, 0, 0));
    }

    /** One connection of a participant can be closed by its id (its login ended), and their others stay. */
    @Test
    void oneConnectionIsClosedByItsId_theParticipantsOthersStay() throws Exception {
        UUID player = UUID.randomUUID();
        WebSocketSession ended = open(player, CAMPAIGN);
        WebSocketSession current = open(player, CAMPAIGN);

        sockets.closeConnection(player, ended.getId());
        sockets.closeConnection(player, "no such connection");
        sockets.closeConnection(UUID.randomUUID(), current.getId());

        verify(ended).close(ParticipantSockets.REMOVED);
        verify(current, never()).close(any());
        assertThat(sockets.connected()).isEqualTo(new ParticipantSockets.Connected(1, 1, 1));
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
