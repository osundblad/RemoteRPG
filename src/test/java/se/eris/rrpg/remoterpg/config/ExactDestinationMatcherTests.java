package se.eris.rrpg.remoterpg.config;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.messaging.Message;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.simp.broker.DefaultSubscriptionRegistry;
import org.springframework.messaging.support.MessageBuilder;

import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** The broker's matching of destinations: each subscription to the one destination it names. */
class ExactDestinationMatcherTests {

    private static final AtomicInteger SUBSCRIPTIONS = new AtomicInteger();

    private final ExactDestinationMatcher matcher = new ExactDestinationMatcher();

    /** The broker's registry of subscriptions, matching as the app's broker does. */
    private DefaultSubscriptionRegistry registry() {
        DefaultSubscriptionRegistry registry = new DefaultSubscriptionRegistry();
        registry.setPathMatcher(matcher);
        return registry;
    }

    private static Message<byte[]> subscription(String connection, String destination) {
        SimpMessageHeaderAccessor accessor = SimpMessageHeaderAccessor.create(SimpMessageType.SUBSCRIBE);
        accessor.setSessionId(connection);
        accessor.setSubscriptionId("sub-" + SUBSCRIPTIONS.incrementAndGet());
        accessor.setDestination(destination);
        return MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());
    }

    private static Message<byte[]> message(String destination) {
        SimpMessageHeaderAccessor accessor = SimpMessageHeaderAccessor.create(SimpMessageType.MESSAGE);
        accessor.setDestination(destination);
        return MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());
    }

    /**
     * A name subscribed to with wildcards or a variable in it is a destination of its own, which no other destination
     * reaches: what the broker sends to a connection's own queue reaches that connection's subscription only.
     */
    @ParameterizedTest
    @ValueSource(strings = {"/queue/*", "/queue/**", "/queue/roll*", "/queue/{name}", "/queue/{name:.*}",
            "/queue/{name:.*)|(.*}", "/queue/{name:.*.*.*.*.*.*.*.*.*.*.*.*.*.*.*.*.*.*.*.*Z}", "/queue/r?ll-userB"})
    void aMessageReachesTheSubscriptionsToItsExactDestinationOnly(String subscribed) {
        DefaultSubscriptionRegistry registry = registry();
        registry.registerSubscription(subscription("A", subscribed));
        registry.registerSubscription(subscription("B", "/queue/roll-userB"));

        assertThat(registry.findSubscriptions(message("/queue/roll-userB"))).containsOnlyKeys("B");
        assertThat(registry.findSubscriptions(message("/queue/errors-userC"))).isEmpty();
        assertThat(registry.findSubscriptions(message(subscribed))).containsOnlyKeys("A");
    }

    @Test
    void noDestinationIsAPattern() {
        assertThat(matcher.isPattern("/queue/*")).isFalse();
        assertThat(matcher.isPattern("/queue/{name}")).isFalse();
        assertThat(matcher.isPattern("/topic/session/x/board/players")).isFalse();
    }

    @Test
    void aDestinationMatchesItselfOnly() {
        assertThat(matcher.match("/queue/roll-userB", "/queue/roll-userB")).isTrue();
        assertThat(matcher.match("/queue/*", "/queue/roll-userB")).isFalse();
        assertThat(matcher.matchStart("/queue/roll-userB", "/queue/roll-userB")).isTrue();
        assertThat(matcher.matchStart("/queue/roll-userB", "/queue")).isFalse();
    }

    @Test
    void aDestinationHasNoVariablesAndNothingBeyondItsName() {
        assertThat(matcher.extractPathWithinPattern("/queue/roll", "/queue/roll")).isEmpty();
        assertThat(matcher.extractUriTemplateVariables("/queue/{name}", "/queue/roll")).isEmpty();
        assertThat(matcher.getPatternComparator("/queue/roll").compare("/queue/*", "/queue/roll")).isZero();
    }

    @Test
    void destinationsAreNotCombined() {
        assertThatThrownBy(() -> matcher.combine("/queue", "roll")).isInstanceOf(UnsupportedOperationException.class);
    }
}
