package se.eris.rrpg.remoterpg.config;

import org.junit.jupiter.api.Test;
import org.springframework.messaging.Message;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import se.eris.rrpg.remoterpg.ws.ConnectionCheck;
import se.eris.rrpg.remoterpg.ws.InboundGuard;
import org.springframework.util.AntPathMatcher;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

import java.time.Duration;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static se.eris.rrpg.remoterpg.QuickWaits.await;

/**
 * The broker's subscriptions keep none of a connection that has disconnected, also one that reaches the broker after
 * the connection's DISCONNECT went through the guard.
 */
class BrokerSubscriptionsTests {

    private final BrokerSubscriptions subscriptions = new BrokerSubscriptions();
    private final InboundGuard guard = new InboundGuard(mock(ConnectionCheck.class), mock(ParticipantSockets.class));
    /** Each connection's attributes, which every message of the connection carries. */
    private final Map<String, Map<String, Object>> attributes = new ConcurrentHashMap<>();

    private Map<String, Object> attributesOf(String connection) {
        return attributes.computeIfAbsent(connection, _ -> new ConcurrentHashMap<>());
    }

    private void subscribe(String connection, String id, String destination) {
        SimpMessageHeaderAccessor accessor = SimpMessageHeaderAccessor.create(SimpMessageType.SUBSCRIBE);
        accessor.setSessionId(connection);
        accessor.setSubscriptionId(id);
        accessor.setDestination(destination);
        accessor.setSessionAttributes(attributesOf(connection));
        subscriptions.registerSubscription(MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders()));
    }

    /** The connection's DISCONNECT, as the guard lets it through (before the broker handles it). */
    private void disconnect(String connection) {
        StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.DISCONNECT);
        accessor.setSessionId(connection);
        accessor.setSessionAttributes(attributesOf(connection));
        Message<byte[]> disconnect = MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());
        assertThat(guard.preSend(disconnect, null)).isSameAs(disconnect);
    }

    private Map<String, ?> subscribersTo(String destination) {
        SimpMessageHeaderAccessor accessor = SimpMessageHeaderAccessor.create(SimpMessageType.MESSAGE);
        accessor.setDestination(destination);
        return subscriptions.findSubscriptions(MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders()));
    }

    @Test
    void aConnectionsSubscriptionsAreKept() {
        subscribe("tab-1", "sub-1", "/topic/players");
        subscribe("tab-1", "sub-2", "/queue/roll-usertab-1");

        assertThat(subscribersTo("/topic/players")).containsOnlyKeys("tab-1");
        assertThat(subscribersTo("/queue/roll-usertab-1")).containsOnlyKeys("tab-1");
    }

    @Test
    void noSubscriptionIsKeptOfAConnectionThatHasDisconnected_norAreItsOthers() {
        subscribe("tab-1", "sub-1", "/topic/players");
        subscribe("tab-2", "sub-1", "/topic/players");

        disconnect("tab-1");
        subscribe("tab-1", "sub-2", "/queue/roll-usertab-1");

        assertThat(subscribersTo("/queue/roll-usertab-1")).isEmpty();
        assertThat(subscribersTo("/topic/players")).as("another connection's stay").containsOnlyKeys("tab-2");
    }

    /**
     * A matcher that takes every destination as a pattern and holds the first match until it is let go, so that a
     * subscription's adding stops between the broker's two records of it: the connection's subscriptions, then the
     * destinations it is found by.
     */
    private static final class HeldMatcher extends AntPathMatcher {

        final CountDownLatch holding = new CountDownLatch(1);
        final CountDownLatch letGo = new CountDownLatch(1);

        @Override
        public boolean isPattern(String path) {
            return true;
        }

        @Override
        public boolean match(String pattern, String path) {
            if (holding.getCount() > 0) {
                holding.countDown();
                try {
                    assertThat(letGo.await(10, TimeUnit.SECONDS)).isTrue();
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }
            return pattern.equals(path);
        }
    }

    /**
     * A connection's subscriptions are ended only once the subscription that is being added is in both of the
     * broker's records, so that a connection that has disconnected keeps none, however its DISCONNECT and its last
     * subscription meet.
     */
    @Test
    void aConnectionThatDisconnectsWhileItsSubscriptionIsAddedKeepsNone() throws InterruptedException {
        HeldMatcher matcher = new HeldMatcher();
        subscriptions.setPathMatcher(matcher);
        assertThat(subscribersTo("/topic/players")).isEmpty();
        Thread subscribing = Thread.ofPlatform().start(() -> subscribe("tab-1", "sub-1", "/topic/players"));
        assertThat(matcher.holding.await(10, TimeUnit.SECONDS)).isTrue();

        Thread disconnecting = Thread.ofPlatform().start(() -> {
            disconnect("tab-1");
            subscriptions.unregisterAllSubscriptions("tab-1");
        });
        // It waits for the subscription to be added, or has ended the connection's subscriptions already
        await().atMost(Duration.ofSeconds(10)).until(() -> disconnecting.getState() == Thread.State.BLOCKED
                || disconnecting.getState() == Thread.State.TERMINATED);
        matcher.letGo.countDown();
        subscribing.join(10_000);
        disconnecting.join(10_000);

        assertThat(subscribersTo("/topic/players")).isEmpty();
    }

    /** Another connection's subscriptions go on while one connection's subscription is being added. */
    @Test
    void anotherConnectionSubscribesAndDisconnectsWhileOnesSubscriptionIsAdded() throws InterruptedException {
        HeldMatcher matcher = new HeldMatcher();
        subscriptions.setPathMatcher(matcher);
        assertThat(subscribersTo("/topic/players")).isEmpty();
        String other = IntStream.range(0, 1000).mapToObj(i -> "tab-" + i)
                .filter(id -> Math.floorMod(id.hashCode(), 256) != Math.floorMod("tab-1".hashCode(), 256))
                .findFirst().orElseThrow();
        Thread subscribing = Thread.ofPlatform().start(() -> subscribe("tab-1", "sub-1", "/topic/players"));
        assertThat(matcher.holding.await(10, TimeUnit.SECONDS)).isTrue();

        Thread others = Thread.ofPlatform().start(() -> {
            subscribe(other, "sub-1", "/queue/roll-user" + other);
            disconnect(other);
            subscriptions.unregisterAllSubscriptions(other);
        });
        others.join(10_000);
        boolean otherWentOn = !others.isAlive();
        matcher.letGo.countDown();
        subscribing.join(10_000);

        assertThat(otherWentOn).isTrue();
        assertThat(subscribersTo("/queue/roll-user" + other)).isEmpty();
        assertThat(subscribersTo("/topic/players")).containsOnlyKeys("tab-1");
    }
}
