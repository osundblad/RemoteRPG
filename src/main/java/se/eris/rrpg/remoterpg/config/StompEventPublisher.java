package se.eris.rrpg.remoterpg.config;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.web.socket.messaging.SessionSubscribeEvent;
import org.springframework.web.socket.messaging.SessionUnsubscribeEvent;

/**
 * The publisher of the STOMP handler's events: it passes on those of a connection (connecting, connected,
 * disconnected) and drops those of a subscription.
 * <p>
 * The handler publishes a subscription's event as soon as the frame is in the connection's queue (the app keeps each
 * connection's frames in order), before the guard has looked at it, and only Spring's registry of users listens: it
 * would keep every SUBSCRIBE a client sends, the refused ones too, until the socket closes, and log an error with the
 * frame's headers for one without a destination. Nothing reads subscriptions from that registry: sending to a user
 * needs only their sessions, which the connection's events keep.
 */
final class StompEventPublisher implements ApplicationEventPublisher {

    private final ApplicationEventPublisher events;

    StompEventPublisher(ApplicationEventPublisher events) {
        this.events = events;
    }

    @Override
    public void publishEvent(Object event) {
        if (!(event instanceof SessionSubscribeEvent) && !(event instanceof SessionUnsubscribeEvent)) {
            events.publishEvent(event);
        }
    }
}
