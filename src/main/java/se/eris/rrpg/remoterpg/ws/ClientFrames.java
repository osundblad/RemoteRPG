package se.eris.rrpg.remoterpg.ws;

import lombok.extern.slf4j.Slf4j;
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
 * A frame the decoder cannot read (an unknown command, such as a lower-case {@code connect}, or a malformed header)
 * ends the message and marks the connection out of order too, with one line in the log, at WARN and in plain printable
 * text: the STOMP handler would log an ERROR with a stack trace for it, beginning with the frame's first characters as
 * they came, line ends and all. A message over the handler's buffer is refused before it reaches this decoder, and
 * logged by the handler still.
 * <p>
 * A message whose reading was stopped for too much waiting ({@link WaitingFrames.TooMuchWaiting}) holds no frames here,
 * rather than being one the handler cannot read, which it logs as an error: the connection is closed for it all the
 * same (see {@link ParticipantSockets}).
 * <p>
 * A command may come in several messages, but in {@link #MAX_PIECES} at most: the handler keeps the pieces and reads
 * them from the first again as each new one comes. The message after that is not handed on, and marks the connection
 * out of order too. The app's client sends each command in one.
 * <p>
 * The frames dropped here never reach the channel, and {@link WaitingFrames} counts them out once their message has
 * been read.
 */
@Slf4j
@Component
public class ClientFrames extends StompDecoder {

    /** The most of an error's text that goes into the log. */
    private static final int LOGGED = 200;

    /**
     * The most messages one command may come in. The app's client uses one; a client that splits its commands, as STOMP
     * clients can be set to, into the usual 8 KB needs 16 for the largest.
     */
    static final int MAX_PIECES = 32;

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
        /** How many messages have come of the command that is not whole yet; 0 between commands. */
        private volatile int pieces;

        /** Whether the connection sent a frame out of order: it is to be closed, and nothing more of it is read. */
        public boolean outOfOrder() {
            return outOfOrder;
        }

        /** Counts one more message in; false, marking the connection, when its command has come in too many. */
        private boolean takes() {
            if (pieces >= MAX_PIECES) {
                outOfOrder = true;
                return false;
            }
            pieces = pieces + 1;
            return true;
        }

        /** The messages come so far have been read: they held {@code whole} frames, and {@code rest} of another. */
        private void read(boolean whole, boolean rest) {
            if (!rest) {
                pieces = 0;
            } else if (whole) {
                pieces = 1;
            }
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

    /**
     * Reads the connection's message ({@code handing} hands it to the STOMP handler) with this its order, unless its
     * command has come in too many messages.
     */
    void reading(Order order, WaitingFrames.Handing handing) throws Exception {
        if (!order.takes()) {
            return;
        }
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
            WaitingFrames.readsInAll(byteBuffer.remaining());
            frames = super.decode(byteBuffer, partialMessageHeaders);
            WaitingFrames.countHeaders(frames);
        } catch (WaitingFrames.TooMuchWaiting stopped) {
            return List.of();
        } catch (RuntimeException unreadable) {
            Order order = READING.get();
            if (order == null) {
                throw unreadable;
            }
            order.outOfOrder = true;
            log.warn("A client sent a STOMP frame that cannot be read, so its connection is closed: {}",
                    plain(unreadable));
            return List.of();
        }
        Order order = READING.get();
        if (order == null) {
            return frames;
        }
        order.read(!frames.isEmpty(), byteBuffer.hasRemaining());
        return order.keep(frames);
    }

    /** What the error says, in printable ASCII alone (anything else as ?) and at most {@link #LOGGED} characters. */
    static String plain(RuntimeException error) {
        String text = error.getClass().getSimpleName() + ": " + error.getMessage();
        String shown = text.length() > LOGGED ? text.substring(0, LOGGED) + "..." : text;
        return shown.replaceAll("[^ -~]", "?");
    }
}
