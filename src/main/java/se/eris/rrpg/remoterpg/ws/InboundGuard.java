package se.eris.rrpg.remoterpg.ws;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.Principals;
import se.eris.rrpg.remoterpg.store.CampaignOrder;

import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

/**
 * Guards what clients send in: a participant may only subscribe to topics of the session they belong to, and may only
 * send to the application's handlers ({@value #APP_PREFIX}...), never straight to a topic or queue, where the broker
 * would hand the message to every subscriber as if the server had sent it. Every handler is a campaign's
 * ({@value #COMMAND_PREFIX}{id}/...), and a command is let through only for the sender's own campaign, its id written
 * as {@link CampaignOrder} reads it: another spelling that the handler would read as the same id would skip the
 * campaign's turn.
 * <p>
 * Every command and subscription is also checked against the participant as they are now ({@link ConnectionCheck}):
 * when they were removed or blocked, or are no longer a game master while the connection is a GM's, the message is
 * dropped and their connections closed, so the app logs in again as they are now, or learns it is out.
 * <p>
 * A connection subscribes to each destination once: subscribing again (each event would then be sent to it twice, or
 * as many times as it subscribed) is refused, as is subscribing past {@value #MAX_SUBSCRIPTIONS} destinations. Each
 * connection's subscriptions are kept here until they end or the connection does.
 * <p>
 * What is refused is dropped, not thrown: the sender is not told either way (its commands are queued, and nothing
 * comes back for a dropped one), and an exception here would be logged as an error with its stack trace for every
 * frame, so a client sending refused frames over and over could fill the server's log. It is logged at debug level.
 */
@Component
public class InboundGuard implements ChannelInterceptor {

    private static final Logger log = LoggerFactory.getLogger(InboundGuard.class);

    /** The most destinations a connection subscribes to: the app subscribes to six at most. */
    static final int MAX_SUBSCRIPTIONS = 16;

    private final ConnectionCheck check;
    private final ParticipantSockets sockets;
    /** Each connection's subscriptions (by its session id): each subscription's id, and the destination. */
    private final ConcurrentMap<String, Map<String, String>> subscriptions = new ConcurrentHashMap<>();

    public InboundGuard(ConnectionCheck check, ParticipantSockets sockets) {
        this.check = check;
        this.sockets = sockets;
    }

    private static final String SESSION_TOPIC_PREFIX = "/topic/session/";
    private static final String USER_QUEUE_PREFIX = "/user/queue/";
    static final String APP_PREFIX = "/app/";
    static final String COMMAND_PREFIX = APP_PREFIX + "session/";

    @Override
    public Message<?> preSend(Message<?> message, MessageChannel channel) {
        StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
        if (accessor == null) {
            return message;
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
        if (StompCommand.UNSUBSCRIBE.equals(accessor.getCommand())) {
            unsubscribed(accessor);
            return message;
        }
        if (StompCommand.DISCONNECT.equals(accessor.getCommand()) && accessor.getSessionId() != null) {
            subscriptions.remove(accessor.getSessionId());
            return message;
        }
        if (!StompCommand.SUBSCRIBE.equals(accessor.getCommand())) {
            return message;
        }
        if (!holds(accessor, true)) {
            return null;
        }
        String destination = accessor.getDestination();
        if (destination != null && destination.startsWith(USER_QUEUE_PREFIX)) {
            return subscribed(message, accessor);
        }
        ParticipantPrincipal login = Principals.find(accessor.getUser()).orElse(null);
        if (destination != null && login != null && destination.startsWith(SESSION_TOPIC_PREFIX)
                && mayListen(login, destination)) {
            return subscribed(message, accessor);
        }
        return refused("Subscribing", destination, accessor);
    }

    /**
     * Keeps the subscription as the connection's, unless it subscribed to the destination already, or to as many
     * destinations as it may: then it is refused.
     */
    private Message<?> subscribed(Message<?> message, StompHeaderAccessor accessor) {
        String connection = accessor.getSessionId();
        String id = accessor.getSubscriptionId();
        String destination = accessor.getDestination();
        if (connection == null || id == null) {
            return message; // the broker refuses a subscription without them
        }
        boolean[] kept = {false};
        subscriptions.compute(connection, (_, existing) -> {
            Map<String, String> own = existing == null ? new HashMap<>() : existing;
            if (!own.containsValue(destination) && own.size() < MAX_SUBSCRIPTIONS) {
                own.put(id, destination);
                kept[0] = true;
            }
            return own.isEmpty() ? null : own;
        });
        return kept[0] ? message : refused("Subscribing again", destination, accessor);
    }

    /** Forgets a subscription that ends, so that its destination may be subscribed to again. */
    private void unsubscribed(StompHeaderAccessor accessor) {
        String connection = accessor.getSessionId();
        String id = accessor.getSubscriptionId();
        if (connection != null && id != null) {
            subscriptions.computeIfPresent(connection, (_, own) -> {
                own.remove(id);
                return own.isEmpty() ? null : own;
            });
        }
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
    private static Message<?> refused(String what, String destination, StompHeaderAccessor accessor) {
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
    static UUID campaignOf(String destination) {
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
                sockets.close(login.participantId(), ParticipantSockets.ROLE_CHANGED);
                yield false;
            }
            case GONE -> {
                sockets.close(login.participantId());
                yield false;
            }
            case ENDED -> {
                // This connection's login alone: the participant's newer ones work
                sockets.closeConnection(login.participantId(), accessor.getSessionId());
                yield false;
            }
        };
    }
}
