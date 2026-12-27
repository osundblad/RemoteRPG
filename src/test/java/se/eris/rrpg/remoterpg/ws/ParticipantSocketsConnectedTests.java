package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.messaging.Message;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.WebSocketSession;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.LoginDetails;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.UserAccess;

import java.io.IOException;
import java.security.Principal;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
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
    private final WaitingFrames frames = new WaitingFrames();
    private ParticipantSockets sockets;
    private WebSocketHandler handler;

    @BeforeEach
    void newSockets() {
        when(check.opening(any())).thenReturn(ConnectionCheck.Verdict.HOLDS);
        sockets = new ParticipantSockets(check, frames, new ClientFrames());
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

    /** What is for somebody as a person, not for their place: whoever else holds the place's login does not get it. */
    @Test
    void whereSomebodyRunsTheCampaignAsThemselves() throws Exception {
        UUID gm = UUID.randomUUID();
        UUID user = UUID.randomUUID();
        WebSocketSession theirs = open(new ParticipantPrincipal(gm, CAMPAIGN, Role.GM), user);
        WebSocketSession anotherTab = open(new ParticipantPrincipal(gm, CAMPAIGN, Role.GM), user);
        open(new ParticipantPrincipal(gm, CAMPAIGN, Role.GM), UUID.randomUUID()); // somebody else signed in there
        open(new ParticipantPrincipal(gm, CAMPAIGN, Role.GM), null);
        open(new ParticipantPrincipal(gm, CAMPAIGN, Role.GM, false, true), user); // a superadmin's visit
        open(new ParticipantPrincipal(gm, CAMPAIGN, Role.PLAYER, true), user);

        assertThat(sockets.runningAs(gm, user)).containsExactlyInAnyOrder(theirs.getId(), anotherTab.getId());
        assertThat(sockets.runningAs(UUID.randomUUID(), user)).isEmpty();
    }

    private WebSocketSession open(ParticipantPrincipal place, UUID signedIn) throws Exception {
        TestingAuthenticationToken login = new TestingAuthenticationToken(place, null);
        login.setDetails(new LoginDetails(new UserAccess.KeptWith(null, 0), null, 0, signedIn, null));
        WebSocketSession session = session(login);
        handler.afterConnectionEstablished(session);
        return session;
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
    @EnumSource(value = ConnectionCheck.Verdict.class, names = {"GONE", "ENDED", "DEMOTED", "LOGGED_OUT"})
    void aConnectionWhoseLoginNoLongerHoldsOnceCountedInIsClosedAtOnce(ConnectionCheck.Verdict verdict)
            throws Exception {
        WebSocketHandler inner = mock(WebSocketHandler.class);
        handler = sockets.decorate(inner);
        WebSocketSession late = session(new ParticipantPrincipal(UUID.randomUUID(), CAMPAIGN, Role.GM, false));
        when(check.opening(late.getPrincipal())).thenReturn(verdict);

        handler.afterConnectionEstablished(late);

        verify(late).close(switch (verdict) {
            case DEMOTED, LOGGED_OUT -> ParticipantSockets.ROLE_CHANGED;
            default -> ParticipantSockets.REMOVED;
        });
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

    /**
     * A login that ends on a browser closes the connections opened with it there, and signing out all of the browser's;
     * the participant's on another device stay.
     */
    @Test
    void aBrowsersConnectionsAreClosed_oneLoginsOrAll_andNoOtherBrowsers() throws Exception {
        UUID player = UUID.randomUUID();
        WebSocketSession here = openOn("browser", player);
        WebSocketSession elsewhere = openOn("another", player);
        WebSocketSession otherPlace = openOn("browser", UUID.randomUUID());
        WebSocketSession unsaid = open(player, CAMPAIGN);
        assertThat(sockets.openLogins()).hasSize(3).contains(new ParticipantSockets.OpenLogin("browser", player),
                new ParticipantSockets.OpenLogin("another", player));

        sockets.closeLogin("browser", player);
        sockets.closeLogin("browser", UUID.randomUUID()); // nobody connected

        verify(here).close(ParticipantSockets.ROLE_CHANGED);
        verify(otherPlace, never()).close(any());

        sockets.closeBrowser("browser");

        verify(otherPlace).close(ParticipantSockets.ROLE_CHANGED);
        verify(elsewhere, never()).close(any());
        verify(unsaid, never()).close(any());
    }

    private WebSocketSession openOn(String httpSession, UUID participant) throws Exception {
        TestingAuthenticationToken login = new TestingAuthenticationToken(
                new ParticipantPrincipal(participant, CAMPAIGN, Role.PLAYER), null);
        login.setDetails(new LoginDetails(new UserAccess.KeptWith(null, 0), httpSession, 0, null, null));
        WebSocketSession session = session(login);
        handler.afterConnectionEstablished(session);
        return session;
    }

    /** A user's connections in every campaign are closed by whose login they opened with; everybody else's stay. */
    @Test
    void aUsersConnectionsAreClosedInEveryCampaign_everybodyElsesStay() throws Exception {
        UUID user = UUID.randomUUID();
        UUID gm = UUID.randomUUID();
        WebSocketSession first = open(gm, CAMPAIGN, user);
        WebSocketSession secondTab = open(gm, CAMPAIGN, user);
        WebSocketSession elsewhere = open(UUID.randomUUID(), OTHER_CAMPAIGN, user);
        WebSocketSession another = open(UUID.randomUUID(), CAMPAIGN, UUID.randomUUID());
        WebSocketSession guest = open(UUID.randomUUID(), CAMPAIGN, null);
        WebSocketSession unsaid = open(UUID.randomUUID(), CAMPAIGN);

        sockets.closeUser(user);

        for (WebSocketSession theirs : List.of(first, secondTab, elsewhere)) {
            verify(theirs).close(ParticipantSockets.REMOVED);
        }
        for (WebSocketSession others : List.of(another, guest, unsaid)) {
            verify(others, never()).close(any());
        }
        verify(check, atLeastOnce()).forget(gm);
        assertThat(sockets.connected()).isEqualTo(new ParticipantSockets.Connected(3, 1, 3));
    }

    /**
     * A connection that closed with a command waiting keeps its place among its participant's until the command has
     * been handled, though nobody has it open: one more past the limit is refused meanwhile.
     */
    @Test
    void aConnectionClosedWithACommandWaitingKeepsItsPlaceUntilItIsHandled_butIsNotConnected() throws Exception {
        UUID player = UUID.randomUUID();
        List<WebSocketSession> open = new ArrayList<>();
        while (open.size() < ParticipantSockets.MAX_CONNECTIONS) {
            open.add(open(player, CAMPAIGN));
        }
        Message<byte[]> command = commandWaiting(open.getFirst());

        handler.afterConnectionClosed(open.getFirst(), CloseStatus.NORMAL);

        assertThat(sockets.connected())
                .isEqualTo(new ParticipantSockets.Connected(1, 1, ParticipantSockets.MAX_CONNECTIONS - 1));
        WebSocketSession refused = open(player, CAMPAIGN);
        verify(refused).close(ParticipantSockets.TOO_MANY);

        frames.afterSendCompletion(command, null, true, null);

        WebSocketSession again = open(player, CAMPAIGN);
        verify(again, never()).close(any());
        assertThat(sockets.connected())
                .isEqualTo(new ParticipantSockets.Connected(1, 1, ParticipantSockets.MAX_CONNECTIONS));
    }

    /** A connection the server could not close no longer counts all the same. */
    @Test
    void aConnectionThatCouldNotBeClosedNoLongerCounts() throws Exception {
        UUID player = UUID.randomUUID();
        WebSocketSession broken = open(player, CAMPAIGN);
        doThrow(new IOException("broken")).when(broken).close(any());

        sockets.close(player);

        assertThat(sockets.connected()).isEqualTo(new ParticipantSockets.Connected(0, 0, 0));
    }

    /** A command read from a message of the connection that waits to be handled, as the STOMP handler reads it. */
    private Message<byte[]> commandWaiting(WebSocketSession session) throws Exception {
        WaitingFrames.Connection connection = session.getAttributes().values().stream()
                .filter(WaitingFrames.Connection.class::isInstance).map(WaitingFrames.Connection.class::cast)
                .findFirst().orElseThrow();
        List<Message<byte[]>> read = new ArrayList<>();
        frames.receive(connection, 10, () -> {
            StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.SEND);
            frames.initHeaders(accessor);
            accessor.setHeader(SimpMessageHeaderAccessor.HEART_BEAT_HEADER, new long[] {0, 0});
            read.add(MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders()));
        });
        return read.getFirst();
    }

    private WebSocketSession open(UUID participant, UUID campaign) throws Exception {
        WebSocketSession session = session(new ParticipantPrincipal(participant, campaign, Role.PLAYER, false));
        handler.afterConnectionEstablished(session);
        return session;
    }

    /** A connection of a login kept with the user, null for a guest's. */
    private WebSocketSession open(UUID participant, UUID campaign, UUID user) throws Exception {
        TestingAuthenticationToken login = new TestingAuthenticationToken(
                new ParticipantPrincipal(participant, campaign, Role.PLAYER, false), null);
        login.setDetails(new LoginDetails(new UserAccess.KeptWith(user, 0), null, 0, null, null));
        WebSocketSession session = session(login);
        handler.afterConnectionEstablished(session);
        return session;
    }

    /** A connection whose closing runs its end, as Tomcat's does, once. */
    private WebSocketSession session(Principal login) throws Exception {
        WebSocketSession session = mock(WebSocketSession.class);
        when(session.getPrincipal()).thenReturn(login);
        when(session.getAttributes()).thenReturn(new HashMap<>());
        when(session.getId()).thenReturn(UUID.randomUUID().toString());
        AtomicBoolean closed = new AtomicBoolean();
        doAnswer(invocation -> {
            if (closed.compareAndSet(false, true)) {
                handler.afterConnectionClosed(session, invocation.getArgument(0));
            }
            return null;
        }).when(session).close(any());
        return session;
    }
}
