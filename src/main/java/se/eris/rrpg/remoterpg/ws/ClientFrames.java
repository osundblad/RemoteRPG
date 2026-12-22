package se.eris.rrpg.remoterpg.ws;

import org.jspecify.annotations.Nullable;
import org.springframework.messaging.Message;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompDecoder;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.stereotype.Component;
import org.springframework.util.MultiValueMap;

import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.List;

/**
 * Reads the STOMP frames clients send, as Spring's decoder does, and keeps each connection to the order the app's client
 * sends them in: CONNECT first and once, then subscriptions, commands and heart-beats, and after its DISCONNECT nothing
 * but heart-beats, which are dropped. The STOMP handler goes on with every frame of a message, even after one it cannot
 * take: it refuses each frame before CONNECT with an ERROR line in the log (thousands for one message), and hands on
 * the commands a client sends after its own DISCONNECT. So a frame out of that order ends the message there: it and
 * what follows are dropped, what came before goes on, and the connection is marked as out of order
 * ({@link Order#outOfOrder}), for {@link ParticipantSockets} to close. Only frames read from what the client sent are
 * looked at: the DISCONNECT the handler makes when a connection closes is never read here, so the commands a closing
 * tab sent before its close are still handled.
 * <p>
 * A message whose reading was stopped for too much waiting ({@link WaitingFrames.TooMuchWaiting}) holds no frames here,
 * rather than being one the handler cannot read, which it logs as an error: the connection is closed for it all the
 * same (see {@link ParticipantSockets}).
 * <p>
 * The frames dropped here never reach the channel, and {@link WaitingFrames} counts them out once their message has
 * been read.
 */
@Component
public class ClientFrames extends StompDecoder {

    /** The order of the connection whose message is being read on this thread. */
    private static final ThreadLocal<Order> READING = new ThreadLocal<>();

    /**
     * How far one connection's STOMP session has come, as its frames are read. A connection's messages are read one at
     * a time.
     */
    public static final class Order {
        private volatile boolean connected;
        private volatile boolean disconnected;
        private volatile boolean outOfOrder;

        /** Whether the connection sent a frame out of order: it is to be closed, and nothing more of it is read. */
        public boolean outOfOrder() {
            return outOfOrder;
        }

        /**
         * The frames that go on: those before the first that is out of order, which marks the connection, without the
         * heart-beats after its DISCONNECT.
         */
        private List<Message<byte[]>> keep(List<Message<byte[]>> frames) {
            List<Message<byte[]>> kept = new ArrayList<>(frames.size());
            for (Message<byte[]> frame : frames) {
                if (outOfOrder) {
                    break;
                }
                StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(frame, StompHeaderAccessor.class);
                StompCommand command = accessor == null ? null : accessor.getCommand();
                boolean heartBeat = accessor == null || accessor.isHeartbeat();
                if (StompCommand.CONNECT.equals(command) || StompCommand.STOMP.equals(command)) {
                    outOfOrder = connected;
                    connected = true;
                } else if (!connected) {
                    outOfOrder = true;
                } else if (disconnected) {
                    outOfOrder = !heartBeat;
                    continue;
                } else if (StompCommand.DISCONNECT.equals(command)) {
                    disconnected = true;
                }
                if (!outOfOrder) {
                    kept.add(frame);
                }
            }
            return kept;
        }
    }

    /** Reads the connection's message ({@code handing} hands it to the STOMP handler) with this its order. */
    void reading(Order order, WaitingFrames.Handing handing) throws Exception {
        READING.set(order);
        try {
            handing.handOn();
        } finally {
            READING.remove();
        }
    }

    @Override
    public List<Message<byte[]>> decode(ByteBuffer byteBuffer,
                                        @Nullable MultiValueMap<String, String> partialMessageHeaders) {
        List<Message<byte[]>> frames;
        try {
            frames = super.decode(byteBuffer, partialMessageHeaders);
        } catch (WaitingFrames.TooMuchWaiting stopped) {
            return List.of();
        }
        Order order = READING.get();
        return order == null ? frames : order.keep(frames);
    }
}
