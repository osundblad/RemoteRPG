package se.eris.rrpg.remoterpg.ws;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.messaging.simp.SimpAttributes;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.BinaryMessage;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.WebSocketMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.WebSocketHandlerDecorator;
import org.springframework.web.socket.handler.WebSocketHandlerDecoratorFactory;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.Principals;

import java.io.IOException;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.stream.Collectors;

/**
 * The open WebSocket connections of each participant, so that they can be closed when something about the participant
 * changes: removed from the campaign or their user blocked ({@link #REMOVED}), the campaign left by them
 * ({@link #LEFT}) or deleted ({@link #CAMPAIGN_DELETED}), where their subscriptions end with the connection and a new one is refused because their login no longer authenticates (see
 * {@link se.eris.rrpg.remoterpg.security.CampaignLoginFilter}); their role changed, the tab logged out or the browser
 * signed out ({@link #ROLE_CHANGED}), where the app asks who it is now and connects again. A participant has at most
 * {@value #MAX_CONNECTIONS} open at once; one more is refused ({@link #TOO_MANY}), as is one without a campaign login
 * ({@link #NOT_LOGGED_IN}), which the app never opens. A connection that has sent more than it may have waiting to be
 * handled is closed ({@link #TOO_MUCH_WAITING}, see {@link WaitingFrames}), and so is one that sends frames in an order
 * the app's client never does ({@link #OUT_OF_ORDER}, see {@link ClientFrames}); each such close is logged once, at
 * info level, as what a client sent rather than a fault of the server's. A closed connection counts among the
 * participant's until nothing it sent waits to be handled any more: so a participant has no more waiting, open or closed,
 * than {@value #MAX_CONNECTIONS} open connections may.
 */
@Slf4j
@Component
public class ParticipantSockets implements WebSocketHandlerDecoratorFactory {

    /** Sent to a removed participant's connections: the app says they are no longer in the campaign. */
    static final CloseStatus REMOVED = CloseStatus.POLICY_VIOLATION.withReason("Removed from the game");
    /** Sent to everybody in a campaign that was deleted: the app says it is gone, by this reason. */
    public static final CloseStatus CAMPAIGN_DELETED =
            CloseStatus.POLICY_VIOLATION.withReason("The campaign was deleted");
    /** Sent to somebody who left the campaign from their home page: a tab still on its board says so. */
    public static final CloseStatus LEFT = CloseStatus.POLICY_VIOLATION.withReason("Left the campaign");
    /** Sent when a participant's role changed: the app asks who it is again and reconnects in the new role. */
    public static final CloseStatus ROLE_CHANGED = new CloseStatus(4001, "Your role changed");
    /**
     * The most connections a participant may have open at once. A tab of the app has one, so this is more tabs than
     * anybody plays in, and a login cannot be used to open connections without end (each holds memory and a
     * subscription of the broker, and its commands a thread while they wait for their campaign's turn).
     */
    static final int MAX_CONNECTIONS = 8;
    /**
     * Sent to a connection opened past {@link #MAX_CONNECTIONS}, which is refused rather than one of those open being
     * closed: closing the oldest would make tabs past the limit take turns closing each other as each reconnects. The
     * app tries again later, as it does after any other close.
     */
    static final CloseStatus TOO_MANY = new CloseStatus(4002, "Too many connections");
    /**
     * Sent to a connection that has sent more than {@link WaitingFrames#MAX_BYTES} that still waits to be handled: the
     * commands it has waiting are dropped. The app connects again, as after any other close.
     */
    static final CloseStatus TOO_MUCH_WAITING = new CloseStatus(4003, "Too many commands waiting");
    /**
     * Sent to a connection that sends a frame out of the order the app's client sends them in, too large or in too many
     * pieces (see {@link ClientFrames}): that frame and the rest of its message are dropped.
     */
    static final CloseStatus OUT_OF_ORDER = CloseStatus.PROTOCOL_ERROR.withReason("Frames out of order");
    /** Sent to a connection without a campaign login, which Spring Security does not let through anyway. */
    static final CloseStatus NOT_LOGGED_IN = CloseStatus.POLICY_VIOLATION.withReason("Not logged in to a campaign");
    /**
     * The status the end of a connection is run again with when it ended while one of its messages was handled: its
     * own status went with the end run as it closed.
     */
    static final CloseStatus CLOSED_WHILE_HANDLED = CloseStatus.SESSION_NOT_RELIABLE;
    /**
     * The attribute that marks a connection whose end has begun: none of its messages is handed on after that (the
     * socket may still deliver some until the client answers its close).
     */
    private static final String ENDED_ATTRIBUTE = ParticipantSockets.class.getName() + ".ended";
    /** The attribute that marks a connection whose end has run again, which it does once at most. */
    private static final String ENDED_AGAIN_ATTRIBUTE = ParticipantSockets.class.getName() + ".endedAgain";
    /** The attribute that marks a connection refused, whose frames and closing are not handed on. */
    private static final String REFUSED_ATTRIBUTE = ParticipantSockets.class.getName() + ".refused";
    /** The attribute that holds what the connection has waiting to be handled (see {@link WaitingFrames}). */
    private static final String WAITING_ATTRIBUTE = ParticipantSockets.class.getName() + ".waiting";
    /** The attribute that holds how far the connection's STOMP session has come (see {@link ClientFrames}). */
    private static final String ORDER_ATTRIBUTE = ParticipantSockets.class.getName() + ".order";

    private final ConcurrentMap<UUID, Set<WebSocketSession>> open = new ConcurrentHashMap<>();
    private final ConnectionCheck check;
    private final WaitingFrames waiting;
    private final ClientFrames frames;

    public ParticipantSockets(ConnectionCheck check, WaitingFrames waiting, ClientFrames frames) {
        this.check = check;
        this.waiting = waiting;
        this.frames = frames;
    }

    @Override
    public @NonNull WebSocketHandler decorate(WebSocketHandler handler) {
        return new WebSocketHandlerDecorator(handler) {
            @Override
            public void afterConnectionEstablished(WebSocketSession session) throws Exception {
                // Before it is counted in: a closing of the participant's connections may end it from then on
                session.getAttributes().put(WAITING_ATTRIBUTE, new WaitingFrames.Connection());
                session.getAttributes().put(ORDER_ATTRIBUTE, new ClientFrames.Order());
                UUID participantId = participantOf(session);
                CloseStatus refusal = participantId == null ? NOT_LOGGED_IN
                        : !opened(participantId, session) ? TOO_MANY
                        : stillHolds(participantId, session);
                if (refusal != null) {
                    // Never handed on: none of its frames is handled, and its closing is not either
                    session.getAttributes().put(REFUSED_ATTRIBUTE, Boolean.TRUE);
                    session.close(refusal);
                    return;
                }
                try {
                    super.afterConnectionEstablished(session);
                } finally {
                    // A closing of the participant's connections may end it while it is handed on: what was kept of
                    // it then is not kept
                    endAgainIfEnded(session);
                }
            }

            @Override
            public void handleMessage(WebSocketSession session, WebSocketMessage<?> message) throws Exception {
                if (refused(session) || ended(session)) {
                    return;
                }
                ClientFrames.Order order = orderOf(session);
                try {
                    if (!waiting.receive(waitingOf(session), message.getPayloadLength(),
                            () -> frames.reading(order, commandBytes(message),
                                    () -> super.handleMessage(session, message)))) {
                        closeFor(session, TOO_MUCH_WAITING);
                    } else if (order.outOfOrder()) {
                        closeFor(session, OUT_OF_ORDER);
                    }
                } finally {
                    // Ended while its message was handled, whose rest may have been handled after the end
                    endAgainIfEnded(session);
                }
            }

            /**
             * Runs the end again, once, when the connection ended while it was handed on or one of its messages was
             * handled, so that nothing kept of it after the end stays. Ending again does nothing more to what was ended
             * already.
             */
            private void endAgainIfEnded(WebSocketSession session) throws Exception {
                if (ended(session) && session.getAttributes().putIfAbsent(ENDED_AGAIN_ATTRIBUTE, Boolean.TRUE) == null) {
                    super.afterConnectionClosed(session, CLOSED_WHILE_HANDLED);
                }
            }

            @Override
            public void afterConnectionClosed(WebSocketSession session, CloseStatus status) throws Exception {
                if (session.getAttributes().get(ReadingPace.ATTRIBUTE) instanceof ReadingPace pace) {
                    pace.end();
                }
                if (refused(session)) {
                    return;
                }
                // Marked first: a message being handled meanwhile runs the end again once it is done (see above)
                session.getAttributes().put(ENDED_ATTRIBUTE, Boolean.TRUE);
                orderOf(session).end();
                // Not refused, so it has a participant
                release(participantOf(session), session);
                super.afterConnectionClosed(session, status);
            }
        };
    }

    /**
     * Counts the connection in as the participant's, unless they have {@value #MAX_CONNECTIONS} open already; false
     * then. In the map's own atomic step for the participant, so connections opened at once are not all let in.
     */
    private boolean opened(UUID participantId, WebSocketSession session) {
        boolean[] added = {false};
        open.compute(participantId, (_, sessions) -> {
            Set<WebSocketSession> kept = sessions == null ? ConcurrentHashMap.newKeySet() : sessions;
            if (kept.size() < MAX_CONNECTIONS) {
                added[0] = kept.add(session);
            }
            return kept.isEmpty() ? null : kept;
        });
        return added[0];
    }

    /**
     * Checks the login again once the connection is counted in as the participant's: its handshake checked it, but a
     * block, removal, change of role or logout made since closed the participant's connections before this one was among
     * them. Null when it holds; else the connection is taken out again, and the status to close it with.
     */
    private CloseStatus stillHolds(UUID participantId, WebSocketSession session) {
        CloseStatus refusal = switch (check.opening(session.getPrincipal())) {
            case HOLDS -> null;
            case DEMOTED, LOGGED_OUT -> ROLE_CHANGED;
            case GONE, ENDED -> REMOVED;
        };
        if (refusal != null) {
            forgetConnection(participantId, session);
        }
        return refusal;
    }

    /**
     * The connection's socket has closed: it no longer counts among the participant's once nothing it sent waits to be
     * handled any more (see {@link WaitingFrames.Connection#closed}).
     */
    private void release(UUID participantId, WebSocketSession session) {
        waitingOf(session).closed(() -> forgetConnection(participantId, session));
    }

    private void forgetConnection(UUID participantId, WebSocketSession session) {
        open.computeIfPresent(participantId, (_, sessions) -> {
            sessions.remove(session);
            return sessions.isEmpty() ? null : sessions;
        });
    }

    /**
     * Closes the connection for what its client sent, saying so once in the log, at info level: a client may do it
     * again and again, and it is no fault of the server's.
     */
    private static void closeFor(WebSocketSession session, CloseStatus status) throws IOException {
        if (session.isOpen()) {
            log.info("Closed WebSocket connection {} of participant {}: {}", session.getId(), participantOf(session),
                    status.getReason());
        }
        session.close(status);
    }

    /** How much the message holds of commands: nothing for a pong, which the STOMP handler passes over. */
    private static int commandBytes(WebSocketMessage<?> message) {
        return message instanceof TextMessage || message instanceof BinaryMessage ? message.getPayloadLength() : 0;
    }

    /** Whether the connection's end has begun. */
    private static boolean ended(WebSocketSession session) {
        return session.getAttributes().containsKey(ENDED_ATTRIBUTE);
    }

    /** Whether the end has begun of the connection whose attributes these are, as Spring hands them to its events. */
    public static boolean hasEnded(SimpAttributes attributes) {
        return attributes.getAttribute(ENDED_ATTRIBUTE) != null;
    }

    /** Whether the end has begun of the connection whose attributes these are, as a message's headers hold them. */
    public static boolean hasEnded(@Nullable Map<String, Object> attributes) {
        return attributes != null && attributes.containsKey(ENDED_ATTRIBUTE);
    }

    private static boolean refused(WebSocketSession session) {
        return Boolean.TRUE.equals(session.getAttributes().get(REFUSED_ATTRIBUTE));
    }

    /** How far the connection's STOMP session has come; every connection has one from the start. */
    private static ClientFrames.Order orderOf(WebSocketSession session) {
        return (ClientFrames.Order) session.getAttributes().get(ORDER_ATTRIBUTE);
    }

    /** What the connection has waiting to be handled; every connection has one from the start. */
    private static WaitingFrames.Connection waitingOf(WebSocketSession session) {
        return (WaitingFrames.Connection) session.getAttributes().get(WAITING_ATTRIBUTE);
    }

    /** Closes every open connection of the participant, e.g. when the GM removes them from the game. */
    public void close(UUID participantId) {
        close(participantId, REMOVED);
    }

    /**
     * Closes one open connection of the participant, by its id (the STOMP session's id), e.g. one whose login works no
     * more while the participant's others do.
     */
    public void closeConnection(UUID participantId, @Nullable String connectionId) {
        Set<WebSocketSession> sessions = open.get(participantId);
        if (sessions == null || connectionId == null) {
            return;
        }
        for (WebSocketSession session : sessions) {
            if (connectionId.equals(session.getId())) {
                close(participantId, session, REMOVED);
            }
        }
    }

    /**
     * The ids (the STOMP sessions') of the participant's open connections where they run the campaign as themselves:
     * the user is signed in on the browser, as of when it connected, and it is neither a superadmin's visit in their
     * place nor theirs as a player.
     */
    public @NonNull Set<String> runningAs(UUID participantId, UUID userId) {
        return open.getOrDefault(participantId, Set.of()).stream()
                .filter(session -> Principals.detailsOf(session.getPrincipal())
                        .filter(login -> userId.equals(login.signedInUserId())).isPresent()
                        && Principals.find(session.getPrincipal())
                        .filter(login -> login.isGm() && !login.visiting()).isPresent())
                .map(WebSocketSession::getId).collect(Collectors.toUnmodifiableSet());
    }

    /** Closes every open connection of the participant with the status, e.g. {@link #ROLE_CHANGED}. */
    public void close(UUID participantId, CloseStatus status) {
        // Something about the participant changed: their next message is checked against how they are now
        check.forget(participantId);
        Set<WebSocketSession> sessions = open.get(participantId);
        if (sessions == null) {
            return;
        }
        for (WebSocketSession session : sessions) {
            close(participantId, session, status);
        }
    }

    /**
     * Closes the participant's open connections that were opened with the HTTP session, whose campaign login of them has
     * ended: the app asks who it is now. Those on their other devices stay.
     */
    public void closeLogin(String httpSessionId, UUID participantId) {
        closeOpenedWith(httpSessionId, participantId, open.getOrDefault(participantId, Set.of()));
    }

    /**
     * Closes every open connection that was opened with the HTTP session, in every campaign: the browser signed out, or
     * somebody signed in on it. The app asks who it is now, and connects again if it is somebody.
     */
    public void closeBrowser(String httpSessionId) {
        open.forEach((participantId, sessions) -> closeOpenedWith(httpSessionId, participantId, sessions));
    }

    /** A campaign login that board connections are open with: the HTTP session's, of the participant. */
    public record OpenLogin(String httpSessionId, UUID participantId) {
    }

    /** The campaign logins that board connections are open with now. */
    @NonNull Set<OpenLogin> openLogins() {
        Set<OpenLogin> logins = new HashSet<>();
        open.forEach((participantId, sessions) -> sessions.forEach(session -> {
            String browser = Principals.httpSessionOf(session.getPrincipal());
            if (browser != null) {
                logins.add(new OpenLogin(browser, participantId));
            }
        }));
        return logins;
    }

    private void closeOpenedWith(String httpSessionId, UUID participantId, Set<WebSocketSession> sessions) {
        for (WebSocketSession session : sessions) {
            if (httpSessionId.equals(Principals.httpSessionOf(session.getPrincipal()))) {
                close(participantId, session, ROLE_CHANGED);
            }
        }
    }

    /**
     * Closes every open connection whose campaign login is the user's, in every campaign, e.g. when they are blocked.
     * The connections know whose they are from their handshake, so this asks the database nothing and works while it
     * does not answer.
     */
    public void closeUser(UUID userId) {
        open.forEach((participantId, sessions) -> {
            for (WebSocketSession session : sessions) {
                if (userId.equals(Principals.keptWithOf(session.getPrincipal()).userId())) {
                    // Their next message is checked against how they are now
                    check.forget(participantId);
                    close(participantId, session, REMOVED);
                }
            }
        });
    }

    /**
     * Closes every open connection whose campaign login was made with the way to sign in, which has been removed: the
     * app connects again, and finds that the login is gone.
     */
    public void closeWay(UUID way) {
        open.forEach((participantId, sessions) -> {
            for (WebSocketSession session : sessions) {
                if (madeWith(session, way)) {
                    // Their next message is checked against how they are now
                    check.forget(participantId);
                    close(participantId, session, ROLE_CHANGED);
                }
            }
        });
    }

    /** Whether a connection is open whose campaign login was made with the way to sign in: a board is open with it. */
    public boolean openWith(UUID way) {
        return open.values().stream().flatMap(Set::stream).anyMatch(session ->
                !ended(session) && madeWith(session, way));
    }

    private static boolean madeWith(WebSocketSession session, UUID way) {
        return way.equals(Principals.keptWithOf(session.getPrincipal()).way());
    }

    /**
     * Closes one connection of the participant, unless it has ended already; its end counts it out, once nothing it
     * sent waits any more. When the closing fails, it is counted out all the same.
     */
    private void close(UUID participantId, WebSocketSession session, CloseStatus status) {
        if (ended(session)) {
            return;
        }
        try {
            session.close(status);
        } catch (IOException | RuntimeException e) {
            log.debug("Could not close a connection of participant {}", participantId, e);
            release(participantId, session);
        }
    }

    /**
     * Who has the board open now: how many participants have a connection open, in how many campaigns, and how many
     * connections that is. The management endpoint {@link ConnectionsEndpoint} tells it to deploy.sh, which waits with
     * restarting the server while a game is under way.
     */
    public @NonNull Connected connected() {
        int participants = 0;
        int connections = 0;
        Set<UUID> campaigns = new HashSet<>();
        for (Set<WebSocketSession> sessions : open.values()) {
            // A set emptied by a closing in the meantime is about to go: nobody of it is connected
            boolean any = false;
            for (WebSocketSession session : sessions) {
                if (ended(session)) {
                    // Closed, its commands still waiting to be handled: nobody has it open
                    continue;
                }
                any = true;
                connections++;
                Principals.find(session.getPrincipal()).ifPresent(login -> campaigns.add(login.sessionId()));
            }
            if (any) {
                participants++;
            }
        }
        return new Connected(participants, campaigns.size(), connections);
    }

    /**
     * What {@link #connected()} tells.
     *
     * @param participants the participants with a connection open (one person in two campaigns counts twice)
     * @param campaigns    the campaigns they are in
     * @param connections  their connections (a tab of the app has one)
     */
    public record Connected(int participants, int campaigns, int connections) {
    }

    private static @Nullable UUID participantOf(WebSocketSession session) {
        return Principals.find(session.getPrincipal()).map(ParticipantPrincipal::participantId).orElse(null);
    }
}
