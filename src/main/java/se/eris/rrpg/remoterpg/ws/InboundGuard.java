package se.eris.rrpg.remoterpg.ws;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.Nullable;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.MessageHandler;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.simp.broker.SimpleBrokerMessageHandler;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.simp.user.UserDestinationMessageHandler;
import org.springframework.messaging.support.ExecutorChannelInterceptor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.Principals;
import se.eris.rrpg.remoterpg.store.CampaignOrder;

import java.util.EnumSet;
import java.util.HashMap;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

/**
 * Guards what clients send in: a participant may only subscribe to topics of the session they belong to and to their
 * own queues, each by the exact name the app uses ({@link #USER_QUEUES}), and may only send to the application's
 * handlers ({@value #APP_PREFIX}...), never straight to a topic or queue, where the broker would hand the message to
 * every subscriber as if the server had sent it. Every handler is a campaign's
 * ({@value #COMMAND_PREFIX}{id}/...), and a command is let through only for the sender's own campaign, its id written
 * as {@link CampaignOrder} reads it: another spelling that the handler would read as the same id would skip the
 * campaign's turn.
 * <p>
 * A client sends the commands of STOMP that the app's client sends ({@link #FROM_CLIENTS}), and heart-beats; any other
 * frame is dropped. Those that concern the connection alone (connecting and disconnecting) name no destination; a
 * DISCONNECT that names one still ends the connection here, as Spring may hand it to the broker all the same. A connection
 * that has disconnected does not connect again, and the broker keeps no session of it: when its CONNECT is handled by
 * the broker after the connection's DISCONNECT went in, the broker is handed the end again. So is the handler of user
 * destinations, which keeps a sender for each connection it passes a subscription on for, until it handles the
 * connection's DISCONNECT: when it handles a subscription of a connection marked as disconnected, it may have
 * handled the DISCONNECT already.
 * <p>
 * Every command and subscription is also checked against the participant as they are now ({@link ConnectionCheck}):
 * when they were removed or blocked, or are no longer a game master while the connection is a GM's, the message is
 * dropped and their connections closed, so the app logs in again as they are now, or learns it is out. A command is
 * checked again once it has its campaign's turn, which it may have waited for ({@link #stillHolds}).
 * <p>
 * A connection subscribes to each destination once, under an id, and until it disconnects: subscribing again (each
 * event would then be sent to it twice, or as many times as it subscribed), under an id it holds, or once it has
 * disconnected (what it sent before may still be waiting to be handled), is refused, and so is a subscription without
 * an id. The app's client never unsubscribes (it ends its connection), so a connection holds seven subscriptions at
 * most, its five queues and its campaign's two topics. They are kept here until the connection disconnects, which
 * marks it as disconnected ({@link #hasDisconnected}) for the broker too: a subscription of its that reaches the
 * broker after that is not kept there either (see the broker's subscriptions in WebSocketConfig).
 * <p>
 * The participant is checked last, as that may ask the database.
 * <p>
 * What is refused is dropped, not thrown: the sender is not told either way (its commands are queued, and nothing
 * comes back for a dropped one), and an exception here would be logged as an error with its stack trace for every
 * frame, so a client sending refused frames over and over could fill the server's log. It is logged at debug level.
 */
@Slf4j
@Component
public class InboundGuard implements ExecutorChannelInterceptor {

    private final ConnectionCheck check;
    private final ParticipantSockets sockets;
    /** Each connection's subscriptions (by its session id): each subscription's id, and the destination. */
    private final ConcurrentMap<String, Map<String, String>> subscriptions = new ConcurrentHashMap<>();

    public InboundGuard(ConnectionCheck check, ParticipantSockets sockets) {
        this.check = check;
        this.sockets = sockets;
    }

    private static final String SESSION_TOPIC_PREFIX = "/topic/session/";
    /**
     * The queues of a connection's own, which the app subscribes to (see {@link BoardEventPublisher}), and the only
     * destinations under {@code /user/} that may be subscribed to: by these exact names, as the broker takes the name
     * subscribed to as it stands.
     */
    static final Set<String> USER_QUEUES = Set.of("/user/queue/errors", "/user/queue/gm-view", "/user/queue/roll",
            "/user/queue/handout", "/user/queue/sheet", "/user/queue/added");
    static final String APP_PREFIX = "/app/";
    /** The commands of STOMP that the app's client sends; heart-beats come as frames without a command. */
    static final Set<StompCommand> FROM_CLIENTS = EnumSet.of(StompCommand.CONNECT, StompCommand.STOMP,
            StompCommand.SEND, StompCommand.SUBSCRIBE, StompCommand.DISCONNECT);
    /** The commands that concern the connection alone, which name no destination. */
    private static final Set<StompCommand> OF_THE_CONNECTION = EnumSet.of(StompCommand.CONNECT, StompCommand.STOMP,
            StompCommand.DISCONNECT);
    /** The commands that open a connection's STOMP session. */
    private static final Set<StompCommand> CONNECTING = EnumSet.of(StompCommand.CONNECT, StompCommand.STOMP);
    /** The connection's attribute that marks it as disconnected, from its DISCONNECT on. */
    private static final String DISCONNECTED = InboundGuard.class.getName() + ".disconnected";
    static final String COMMAND_PREFIX = APP_PREFIX + "session/";

    @Override
    public @Nullable Message<?> preSend(Message<?> message, MessageChannel channel) {
        StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
        if (accessor == null) {
            return message;
        }
        StompCommand command = accessor.getCommand();
        if (command != null && !FROM_CLIENTS.contains(command)
                || OF_THE_CONNECTION.contains(command) && accessor.getDestination() != null) {
            if (StompCommand.DISCONNECT.equals(command)) {
                // Spring may hand a dropped DISCONNECT to the broker all the same (one naming a destination of its)
                disconnected(accessor);
            }
            return refused(String.valueOf(command), accessor.getDestination(), accessor);
        }
        if (StompCommand.SEND.equals(accessor.getCommand())) {
            String destination = accessor.getDestination();
            if (destination == null || !destination.startsWith(APP_PREFIX)) {
                return refused("Sending", destination, accessor);
            }
            // A command is for a campaign, and comes from a login in that campaign, whatever its handler checks
            UUID campaign = campaignOf(destination);
            if (campaign == null || !sentFrom(accessor, campaign)) {
                return refused("Sending", destination, accessor);
            }
            return holds(accessor, false) ? message : null;
        }
        Map<String, Object> attributes = accessor.getSessionAttributes();
        String connection = accessor.getSessionId();
        if (CONNECTING.contains(command) && hasDisconnected(attributes)) {
            // A connection that has ended does not connect again
            return refused(String.valueOf(command), null, accessor);
        }
        if (StompCommand.DISCONNECT.equals(command)) {
            disconnected(accessor);
            return message;
        }
        if (!StompCommand.SUBSCRIBE.equals(command)) {
            return message;
        }
        String destination = accessor.getDestination();
        String id = accessor.getSubscriptionId();
        if (destination == null || connection == null || id == null || hasDisconnected(attributes)
                || !maySubscribe(accessor, destination) || holdsAlready(connection, id, destination)) {
            return refused("Subscribing", destination, accessor);
        }
        if (!holds(accessor, true)) {
            return null;
        }
        return subscribed(message, accessor, attributes);
    }

    /**
     * A connection that has disconnected is never left connected in the broker, which may handle its CONNECT and its
     * DISCONNECT in either order: once the broker has handled a CONNECT of a connection marked as disconnected, it is
     * ended there again. The connection is marked before its DISCONNECT goes on, so either the mark is seen here, or
     * the DISCONNECT reaches the broker after this CONNECT. A client's own DISCONNECT right behind its CONNECT is seen
     * here too, and the broker then ends the connection twice: the client, which was leaving, may get an ERROR for the
     * second, once.
     * <p>
     * The same for the handler of user destinations and a subscription to one of the connection's own queues: once it
     * has handled one of a connection marked as disconnected, it is handed the end again, which lets go of the sender
     * it made for the connection.
     */
    @Override
    public void afterMessageHandled(Message<?> message, MessageChannel channel, MessageHandler handler,
                                    @Nullable Exception ex) {
        StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
        if (accessor == null || !hasDisconnected(accessor.getSessionAttributes())) {
            return;
        }
        StompCommand command = accessor.getCommand();
        boolean connectInBroker = CONNECTING.contains(command) && handler instanceof SimpleBrokerMessageHandler;
        boolean subscribedToOwnQueue = StompCommand.SUBSCRIBE.equals(command)
                && handler instanceof UserDestinationMessageHandler;
        if (!connectInBroker && !subscribedToOwnQueue) {
            return;
        }
        SimpMessageHeaderAccessor end = SimpMessageHeaderAccessor.create(SimpMessageType.DISCONNECT);
        end.setSessionId(accessor.getSessionId());
        end.setSessionAttributes(accessor.getSessionAttributes());
        end.setUser(accessor.getUser());
        handler.handleMessage(MessageBuilder.createMessage(new byte[0], end.getMessageHeaders()));
    }

    /**
     * Marks the connection as disconnected and forgets its subscriptions: marked first, so that no subscription is kept
     * once the connection's are forgotten (see {@link #subscribed}).
     */
    private void disconnected(StompHeaderAccessor accessor) {
        Map<String, Object> attributes = accessor.getSessionAttributes();
        if (attributes != null) {
            attributes.put(DISCONNECTED, Boolean.TRUE);
        }
        String connection = accessor.getSessionId();
        if (connection != null) {
            subscriptions.remove(connection);
        }
    }

    /** Whether the sender may subscribe to the destination: one of its own queues, or a topic it may hear. */
    private static boolean maySubscribe(StompHeaderAccessor accessor, String destination) {
        if (USER_QUEUES.contains(destination)) {
            return true;
        }
        ParticipantPrincipal login = Principals.find(accessor.getUser()).orElse(null);
        return login != null && destination.startsWith(SESSION_TOPIC_PREFIX) && mayListen(login, destination);
    }

    /** Whether the connection holds a subscription with the id, or one to the destination. */
    private boolean holdsAlready(String connection, String id, String destination) {
        Map<String, String> own = subscriptions.get(connection);
        return own != null && (own.containsKey(id) || own.containsValue(destination));
    }

    /**
     * Keeps the subscription as the connection's, unless it holds a subscription with its id or one to its destination
     * by now, or has disconnected by now (its DISCONNECT may come at any time, when its socket closes): then it is
     * refused. Both are read again here, where the connection's subscriptions are changed one at a time.
     */
    private Message<?> subscribed(Message<?> message, StompHeaderAccessor accessor, Map<String, Object> attributes) {
        String connection = accessor.getSessionId();
        String id = accessor.getSubscriptionId();
        String destination = accessor.getDestination();
        boolean[] kept = {false};
        subscriptions.compute(connection, (_, existing) -> {
            Map<String, String> own = existing == null ? new HashMap<>() : existing;
            if (!hasDisconnected(attributes) && !own.containsKey(id) && !own.containsValue(destination)) {
                own.put(id, destination);
                kept[0] = true;
            }
            return own.isEmpty() ? null : own;
        });
        return kept[0] ? message : refused("Subscribing", destination, accessor);
    }

    /**
     * Whether the connection whose attributes these are has disconnected: its DISCONNECT went through, the client's or
     * the one sent when its socket closed.
     */
    public static boolean hasDisconnected(@Nullable Map<String, Object> attributes) {
        return attributes != null && attributes.containsKey(DISCONNECTED);
    }

    /** How many connections have subscriptions kept, for tests: none once every connection has ended. */
    int connections() {
        return subscriptions.size();
    }

    /**
     * Whether the connection has subscriptions kept, for tests that share the application with others, whose
     * connections may still be closing: none once it has ended.
     */
    boolean keepsSubscriptionsOf(String connection) {
        return subscriptions.containsKey(connection);
    }

    /** Drops a frame the guard refuses, noting it at debug level only (see the class comment). */
    private static @Nullable Message<?> refused(String what, String destination, StompHeaderAccessor accessor) {
        log.debug("{} to {} refused in session {}", what, destination, accessor.getSessionId());
        return null;
    }

    /**
     * Whether the login may listen to the topic: its own campaign's players' topic (the GM too, to see the board as
     * the players do), or its GM topic for a game master only, as that carries hidden things (walls, NPCs in the dark).
     */
    private static boolean mayListen(ParticipantPrincipal login, String topic) {
        UUID campaign = login.sessionId();
        return topic.equals(BoardEventPublisher.playersTopic(campaign))
                || login.isGm() && topic.equals(BoardEventPublisher.gmTopic(campaign));
    }

    /**
     * The campaign a command is for: the id right after {@value #COMMAND_PREFIX}, written as an id is (in either
     * case), so that the command takes that campaign's turn (see {@link CampaignOrder}). Null for anything else.
     */
    static @Nullable UUID campaignOf(String destination) {
        UUID campaign = CampaignOrder.campaignOf(destination);
        if (campaign == null) {
            return null;
        }
        String prefix = COMMAND_PREFIX + campaign + "/";
        return destination.regionMatches(true, 0, prefix, 0, prefix.length()) ? campaign : null;
    }

    /** Whether the connection's campaign login is in the campaign; false without one. */
    private static boolean sentFrom(StompHeaderAccessor accessor, UUID campaign) {
        return Principals.find(accessor.getUser()).map(login -> login.sessionId().equals(campaign)).orElse(false);
    }

    /**
     * Whether the login of the connection that sent the command, which was let in before it waited for its campaign's
     * turn, still holds in that turn ({@link CampaignOrderInterceptor}); when it does not, the command is to be
     * dropped, and {@link #closeEnded} called once the turn is over.
     */
    boolean stillHolds(Message<?> command) {
        StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(command, StompHeaderAccessor.class);
        return accessor == null || accessor.getUser() == null || Principals.find(accessor.getUser()).isEmpty()
                || check.forCommand(accessor.getUser()) == ConnectionCheck.Verdict.HOLDS;
    }

    /**
     * Closes the connections of a command's sender whose login holds no more, as for a command just sent. Without the
     * campaign's turn: a browser that has stopped reading may keep this waiting.
     */
    void closeEnded(Message<?> command) {
        StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(command, StompHeaderAccessor.class);
        if (accessor != null) {
            holds(accessor, false);
        }
    }

    /**
     * Whether the connection's login still holds; when it does not, its participant's connections are closed. A
     * connection without a campaign login holds: the handlers and the topics refuse it themselves.
     */
    private boolean holds(StompHeaderAccessor accessor, boolean subscribing) {
        ParticipantPrincipal login = Principals.find(accessor.getUser()).orElse(null);
        if (login == null) {
            return true;
        }
        ConnectionCheck.Verdict verdict = subscribing ? check.now(accessor.getUser())
                : check.forCommand(accessor.getUser());
        return switch (verdict) {
            case HOLDS -> true;
            case DEMOTED -> {
                if (ParticipantSockets.hasEnded(accessor.getSessionAttributes())) {
                    // A command still waiting on a connection the change of role closed: the participant's newer
                    // connections, with their new role, stay
                    sockets.closeConnection(login.participantId(), accessor.getSessionId());
                } else {
                    sockets.close(login.participantId(), ParticipantSockets.ROLE_CHANGED);
                }
                yield false;
            }
            case GONE -> {
                sockets.close(login.participantId());
                yield false;
            }
            case ENDED, LOGGED_OUT -> {
                // This connection's login alone: the participant's newer ones work
                sockets.closeConnection(login.participantId(), accessor.getSessionId());
                yield false;
            }
        };
    }
}
