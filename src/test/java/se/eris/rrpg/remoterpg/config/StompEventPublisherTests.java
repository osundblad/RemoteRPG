package se.eris.rrpg.remoterpg.config;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.messaging.Message;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.messaging.SessionConnectEvent;
import org.springframework.web.socket.messaging.SessionConnectedEvent;
import org.springframework.web.socket.messaging.SessionDisconnectEvent;
import org.springframework.web.socket.messaging.SessionSubscribeEvent;
import org.springframework.web.socket.messaging.SessionUnsubscribeEvent;

import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

class StompEventPublisherTests {

    private static final Message<byte[]> FRAME = MessageBuilder.withPayload(new byte[0]).build();

    private final List<Object> published = new ArrayList<>();
    private final StompEventPublisher publisher = new StompEventPublisher(published::add);

    static Stream<Object> eventsOfAConnection() {
        return Stream.of(new SessionConnectEvent("handler", FRAME), new SessionConnectedEvent("handler", FRAME),
                new SessionDisconnectEvent("handler", FRAME, "s-1", CloseStatus.NORMAL), "an event of another kind");
    }

    static Stream<Object> eventsOfASubscription() {
        return Stream.of(new SessionSubscribeEvent("handler", FRAME), new SessionUnsubscribeEvent("handler", FRAME));
    }

    @ParameterizedTest
    @MethodSource("eventsOfAConnection")
    void passesOnTheEventsOfAConnection(Object event) {
        publisher.publishEvent(event);

        assertThat(published).containsExactly(event);
    }

    @ParameterizedTest
    @MethodSource("eventsOfASubscription")
    void dropsTheEventsOfASubscription(Object event) {
        publisher.publishEvent(event);

        assertThat(published).isEmpty();
    }
}
