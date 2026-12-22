package se.eris.rrpg.remoterpg.config;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.messaging.simp.SimpAttributes;
import org.springframework.messaging.simp.SimpAttributesContextHolder;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.messaging.SessionConnectedEvent;
import org.springframework.web.socket.messaging.SessionDisconnectEvent;
import org.springframework.web.socket.messaging.SessionSubscribeEvent;
import org.springframework.web.socket.messaging.SessionUnsubscribeEvent;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

import java.util.function.Consumer;

/**
 * The publisher of the STOMP handler's events: it passes on those of a connection (connecting, connected,
 * disconnected) and drops those of a subscription.
 * <p>
 * The handler publishes a subscription's event as soon as the frame is in the connection's queue (the app keeps each
 * connection's frames in order), before the guard has looked at it, so the subscriptions the server keeps are the
 * guard's and the broker's alone. Only Spring's registry of users listens to those events, and nothing reads
 * subscriptions from it: sending to a user needs only their sessions, which the connection's events keep.
 * <p>
 * A connection may be told it is connected after its end has gone by: the end is then told the registry of users
 * again, after the connected event, so that it keeps no session of it. Its end is marked before it is published (see
 * {@link ParticipantSockets}), so either the mark is seen here, or the end is published after this event. Only the
 * registry is told: the connected event is published on a thread of the pool that sends to every client, and the
 * application's other listeners of a connection's end (the drags it left, which wait for their campaign's turn) heard
 * of the end when it went by.
 */
final class StompEventPublisher implements ApplicationEventPublisher {

    private final ApplicationEventPublisher events;
    private final Consumer<SessionDisconnectEvent> registryOfUsers;

    /**
     * @param events          the application's events, which the connection's events go to
     * @param registryOfUsers tells Spring's registry of users of a connection's end
     */
    StompEventPublisher(ApplicationEventPublisher events, Consumer<SessionDisconnectEvent> registryOfUsers) {
        this.events = events;
        this.registryOfUsers = registryOfUsers;
    }

    @Override
    public void publishEvent(Object event) {
        if (event instanceof SessionSubscribeEvent || event instanceof SessionUnsubscribeEvent) {
            return;
        }
        events.publishEvent(event);
        SimpAttributes connection = SimpAttributesContextHolder.getAttributes();
        if (event instanceof SessionConnectedEvent connected && connection != null
                && ParticipantSockets.hasEnded(connection)) {
            registryOfUsers.accept(new SessionDisconnectEvent(connected.getSource(), connected.getMessage(),
                    connection.getSessionId(), CloseStatus.SESSION_NOT_RELIABLE, connected.getUser()));
        }
    }
}
