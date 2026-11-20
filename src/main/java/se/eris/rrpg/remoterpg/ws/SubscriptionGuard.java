package se.eris.rrpg.remoterpg.ws;

import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.MessagingException;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.Principals;

import java.util.UUID;

/**
 * Guards what clients send in: a participant may only subscribe to topics of the session they belong to, and may only
 * send to the application's handlers ({@value #APP_PREFIX}...), never straight to a topic or queue, where the broker
 * would hand the message to every subscriber as if the server had sent it.
 * <p>
 * Every command and subscription is also checked against the participant as they are now ({@link ConnectionCheck}):
 * when they were removed or blocked, or are no longer a game master while the connection is a GM's, the message is
 * dropped and their connections closed, so the app logs in again as they are now, or learns it is out.
 */
@Component
public class SubscriptionGuard implements ChannelInterceptor {

    private final ConnectionCheck check;
    private final ParticipantSockets sockets;

    public SubscriptionGuard(ConnectionCheck check, ParticipantSockets sockets) {
        this.check = check;
        this.sockets = sockets;
    }

    private static final String SESSION_TOPIC_PREFIX = "/topic/session/";
    private static final String USER_QUEUE_PREFIX = "/user/queue/";
    static final String APP_PREFIX = "/app/";

    @Override
    public Message<?> preSend(Message<?> message, MessageChannel channel) {
        StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
        if (accessor == null) {
            return message;
        }
        if (StompCommand.SEND.equals(accessor.getCommand())) {
            String destination = accessor.getDestination();
            if (destination == null || !destination.startsWith(APP_PREFIX)) {
                throw new MessagingException("Sending not allowed: " + destination);
            }
            // A command for a campaign comes from a login in that campaign, whatever its handler checks
            UUID campaign = CampaignOrder.campaignOf(destination);
            if (campaign != null && !sentFrom(accessor, campaign)) {
                throw new MessagingException("Sending not allowed: " + destination);
            }
            return holds(accessor, false) ? message : null;
        }
        if (!StompCommand.SUBSCRIBE.equals(accessor.getCommand())) {
            return message;
        }
        if (!holds(accessor, true)) {
            return null;
        }
        String destination = accessor.getDestination();
        if (destination == null) {
            throw new MessagingException("Missing destination");
        }
        if (destination.startsWith(USER_QUEUE_PREFIX)) {
            return message;
        }
        if (destination.startsWith(SESSION_TOPIC_PREFIX)) {
            ParticipantPrincipal principal = Principals.from(accessor.getUser());
            String rest = destination.substring(SESSION_TOPIC_PREFIX.length());
            String sessionPart = rest.contains("/") ? rest.substring(0, rest.indexOf('/')) : rest;
            try {
                UUID sessionId = UUID.fromString(sessionPart);
                if (sessionId.equals(principal.sessionId())) {
                    // The GM topic carries hidden things (walls, NPCs in the dark); only the GM may listen to it.
                    if (destination.equals(BoardEventPublisher.gmTopic(sessionId)) && principal.isGm()) {
                        return message;
                    }
                    // The GM may listen to the players' topic too, to see the board as the players do.
                    if (destination.equals(BoardEventPublisher.playersTopic(sessionId))) {
                        return message;
                    }
                }
            } catch (IllegalArgumentException ignored) {
                // fall through to rejection
            }
        }
        throw new MessagingException("Subscription not allowed: " + destination);
    }

    /** Whether the connection's campaign login is in the campaign; false without one. */
    private static boolean sentFrom(StompHeaderAccessor accessor, UUID campaign) {
        try {
            return Principals.from(accessor.getUser()).sessionId().equals(campaign);
        } catch (RuntimeException noLogin) {
            return false;
        }
    }

    /**
     * Whether the connection's login still holds; when it does not, its participant's connections are closed. A
     * connection without a campaign login holds: the handlers and the topics refuse it themselves.
     */
    private boolean holds(StompHeaderAccessor accessor, boolean subscribing) {
        ParticipantPrincipal login;
        try {
            login = Principals.from(accessor.getUser());
        } catch (RuntimeException noLogin) {
            return true;
        }
        ConnectionCheck.Verdict verdict = subscribing ? check.now(login) : check.forCommand(login);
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
        };
    }
}
