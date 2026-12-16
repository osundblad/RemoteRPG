package se.eris.rrpg.remoterpg.config;

import org.springframework.messaging.Message;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.broker.DefaultSubscriptionRegistry;
import se.eris.rrpg.remoterpg.ws.InboundGuard;

/**
 * The broker's subscriptions, which keeps none of a connection that has disconnected ({@link InboundGuard}), however
 * late a subscription of its is handled: one added once the connection has disconnected ends with its others. A
 * connection's subscription is added, and its subscriptions ended, one at a time, so that neither sees half of the
 * other; other connections' go on meanwhile.
 */
final class BrokerSubscriptions extends DefaultSubscriptionRegistry {

    /** The locks the connections share, each connection always the same one by its id. */
    private final Object[] locks = new Object[256];

    BrokerSubscriptions() {
        for (int i = 0; i < locks.length; i++) {
            locks[i] = new Object();
        }
    }

    private Object lockOf(String sessionId) {
        return locks[Math.floorMod(sessionId.hashCode(), locks.length)];
    }

    @Override
    protected void addSubscriptionInternal(String sessionId, String subscriptionId, String destination,
                                           Message<?> message) {
        synchronized (lockOf(sessionId)) {
            super.addSubscriptionInternal(sessionId, subscriptionId, destination, message);
            // Read once it is added: the connection is marked as disconnected before the broker ends its subscriptions
            if (InboundGuard.hasDisconnected(SimpMessageHeaderAccessor.getSessionAttributes(message.getHeaders()))) {
                super.unregisterAllSubscriptions(sessionId);
            }
        }
    }

    @Override
    public void unregisterAllSubscriptions(String sessionId) {
        synchronized (lockOf(sessionId)) {
            super.unregisterAllSubscriptions(sessionId);
        }
    }
}
