package se.eris.rrpg.remoterpg;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.support.AbstractSubscribableChannel;
import org.springframework.messaging.support.ChannelInterceptor;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * The messages the server sends its clients through the STOMP broker (board events, sheets, rolls), as they enter the
 * broker channel: on what destination, and the JSON that the SimpMessagingTemplate made of the event. A bean of the
 * shared context ({@link ApplicationTest}), so every test class running in it sends through it: a test watches one
 * destination (its own campaign's topic) from a point on, and only what is sent there while it watches is kept.
 */
@TestConfiguration(proxyBeanMethods = false)
public class BrokerMessageRecorder implements ChannelInterceptor {

    /** The destinations watched now. */
    private final List<Watch> watches = new CopyOnWriteArrayList<>();

    @Autowired
    void listenTo(@Qualifier("brokerChannel") AbstractSubscribableChannel brokerChannel) {
        brokerChannel.addInterceptor(this);
    }

    /** Keeps the message for each watch of its destination; sent on the thread that sends it, before the broker. */
    @Override
    public Message<?> preSend(Message<?> message, MessageChannel channel) {
        String destination = SimpMessageHeaderAccessor.getDestination(message.getHeaders());
        if (destination != null) {
            String payload = message.getPayload() instanceof byte[] bytes
                    ? new String(bytes, StandardCharsets.UTF_8)
                    : String.valueOf(message.getPayload());
            watches.stream().filter(watch -> watch.destination.equals(destination))
                    .forEach(watch -> watch.payloads.add(payload));
        }
        return message;
    }

    /** Starts keeping what is sent to the destination, until the watch is closed. */
    public Watch watch(String destination) {
        Watch watch = new Watch(destination);
        watches.add(watch);
        return watch;
    }

    /** What has been sent to one destination since the watch began, in the order sent. */
    public final class Watch implements AutoCloseable {

        private final String destination;
        private final List<String> payloads = new CopyOnWriteArrayList<>();

        private Watch(String destination) {
            this.destination = destination;
        }

        /** The payloads sent so far, as JSON text. */
        public List<String> payloads() {
            return List.copyOf(payloads);
        }

        /** Stops keeping what is sent; what was kept stays. */
        @Override
        public void close() {
            watches.remove(this);
        }
    }
}
