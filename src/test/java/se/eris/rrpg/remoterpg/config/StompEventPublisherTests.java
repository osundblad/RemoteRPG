package se.eris.rrpg.remoterpg.config;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.context.ApplicationEvent;
import org.springframework.messaging.Message;
import org.springframework.messaging.simp.SimpAttributes;
import org.springframework.messaging.simp.SimpAttributesContextHolder;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.messaging.DefaultSimpUserRegistry;
import org.springframework.web.socket.messaging.SessionConnectEvent;
import org.springframework.web.socket.messaging.SessionConnectedEvent;
import org.springframework.web.socket.messaging.SessionDisconnectEvent;
import org.springframework.web.socket.messaging.SessionSubscribeEvent;
import org.springframework.web.socket.messaging.SessionUnsubscribeEvent;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.ws.ClientFrames;
import se.eris.rrpg.remoterpg.ws.ConnectionCheck;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;
import se.eris.rrpg.remoterpg.ws.WaitingFrames;

import java.security.Principal;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class StompEventPublisherTests {

    private static final Message<byte[]> FRAME = MessageBuilder.withPayload(new byte[0]).build();

    private final List<Object> published = new ArrayList<>();
    private final List<SessionDisconnectEvent> toldTheRegistry = new ArrayList<>();
    private final StompEventPublisher publisher = new StompEventPublisher(published::add, toldTheRegistry::add);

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

    @AfterEach
    void noConnectionAttributes() {
        SimpAttributesContextHolder.resetAttributes();
    }

    @Test
    void aConnectionToldItIsConnectedBeforeItsEndIsNotEndedAgain() throws Exception {
        SimpAttributesContextHolder.setAttributes(new SimpAttributes("s-1", attributesOfAConnection(false)));
        SessionConnectedEvent connected = new SessionConnectedEvent("handler", FRAME);

        publisher.publishEvent(connected);

        assertThat(published).containsExactly(connected);
        assertThat(toldTheRegistry).isEmpty();
    }

    /**
     * Its end may have gone by already, before the registry of users took it in as connected: the registry is told of
     * the end again, and only the registry. The connected event is published on a thread of the pool that sends to
     * every client, which no other listener of a connection's end may hold (the drags it left wait for their
     * campaign's turn), and they heard of the end when it went by.
     */
    @Test
    void aConnectionToldItIsConnectedAfterItsEndHasBegunIsEndedAgainInTheRegistryOfUsersAlone() throws Exception {
        SimpAttributesContextHolder.setAttributes(new SimpAttributes("s-1", attributesOfAConnection(true)));
        SessionConnectedEvent connected = new SessionConnectedEvent("handler", FRAME);

        publisher.publishEvent(connected);

        assertThat(published).containsExactly(connected);
        assertThat(toldTheRegistry).singleElement()
                .satisfies(end -> assertThat(end.getSessionId()).isEqualTo("s-1"));
    }

    /**
     * With Spring's own registry of users, which reads the connection from the connected event's message (the broker's
     * answer to CONNECT carries its session id): a connection ended before it was told it is connected leaves no
     * session there, and one still open stays.
     */
    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void theRegistryOfUsersKeepsNoSessionOfAConnectionEndedBeforeItWasConnected(boolean ended) throws Exception {
        DefaultSimpUserRegistry registry = new DefaultSimpUserRegistry();
        StompEventPublisher toRegistry = new StompEventPublisher(event -> registry.onApplicationEvent(
                (ApplicationEvent) event), registry::onApplicationEvent);
        SimpAttributesContextHolder.setAttributes(new SimpAttributes("s-1", attributesOfAConnection(ended)));
        SimpMessageHeaderAccessor ack = SimpMessageHeaderAccessor.create(SimpMessageType.CONNECT_ACK);
        ack.setSessionId("s-1");
        Principal alice = () -> "alice";

        toRegistry.publishEvent(new SessionConnectedEvent("handler",
                MessageBuilder.createMessage(new byte[0], ack.getMessageHeaders()), alice));

        assertThat(registry.getUserCount()).isEqualTo(ended ? 0 : 1);
    }

    /** The attributes of a connection that {@link ParticipantSockets} let in, and ended if asked to. */
    private static Map<String, Object> attributesOfAConnection(boolean ended) throws Exception {
        ConnectionCheck check = mock(ConnectionCheck.class);
        when(check.opening(any())).thenReturn(ConnectionCheck.Verdict.HOLDS);
        WebSocketHandler handler = new ParticipantSockets(check, new WaitingFrames(), new ClientFrames())
                .decorate(mock(WebSocketHandler.class));
        Map<String, Object> attributes = new ConcurrentHashMap<>();
        WebSocketSession session = mock(WebSocketSession.class);
        when(session.getPrincipal()).thenReturn(new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(),
                Role.PLAYER, false));
        when(session.getAttributes()).thenReturn(attributes);
        when(session.getId()).thenReturn("s-1");
        handler.afterConnectionEstablished(session);
        if (ended) {
            handler.afterConnectionClosed(session, CloseStatus.NORMAL);
        }
        return attributes;
    }

    @ParameterizedTest
    @MethodSource("eventsOfASubscription")
    void dropsTheEventsOfASubscription(Object event) {
        publisher.publishEvent(event);

        assertThat(published).isEmpty();
    }
}
