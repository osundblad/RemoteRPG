package se.eris.rrpg.remoterpg.ws;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.Nullable;
import org.springframework.messaging.Message;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompConversionException;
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
 * they came, line ends and all. So does a command whose {@code content-length} is no number or more than a command may
 * be, which the handler would fail on once it has been read here.
 * <p>
 * A message whose reading was stopped for too much waiting ({@link WaitingFrames.TooMuchWaiting}) holds no frames here,
 * rather than being one the handler cannot read, which it logs as an error: the connection is closed for it all the
 * same (see {@link ParticipantSockets}).
 * <p>
 * A command may come in several messages, but in {@link #MAX_PIECES} at most, and be {@link #MAX_COMMAND} bytes: the
 * message past either is not handed on, and marks the connection out of order too. The app's client sends each command
 * in one. The handler keeps the pieces and would read them from the first again as each new one comes; here they are
 * read only when the new ones hold a NUL, which ends every command, and {@link #MAX_READINGS} times at most when no
 * command is whole then.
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

    /** The largest command a client may send, in bytes, in one message or in several. */
    public static final int MAX_COMMAND = 128 * 1024;

    /** How many times what has come of one command is read without finding it whole. */
    static final int MAX_READINGS = 4;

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
        /** The bytes that have come of it. */
        private volatile int held;
        /** How many of those have been looked through for its end. */
        private volatile int lookedThrough;
        /** How many times it has been read without being whole. */
        private volatile int readings;
        private volatile boolean ended;

        /** Whether the connection sent a frame out of order: it is to be closed, and nothing more of it is read. */
        public boolean outOfOrder() {
            return outOfOrder;
        }

        /** The connection has closed: no frame read from now on goes on, as the STOMP handler does not know it. */
        void end() {
            ended = true;
        }

        /**
         * Counts one more message of so many bytes in; false, marking the connection, when its command has come in too
         * many or is too large. One of no bytes is part of no command.
         */
        private boolean takes(int bytes) {
            if (bytes == 0) {
                return true;
            }
            if (pieces >= MAX_PIECES || held + bytes > MAX_COMMAND) {
                outOfOrder = true;
                return false;
            }
            pieces = pieces + 1;
            held = held + bytes;
            return true;
        }

        /**
         * Whether what has come may hold a whole frame: a NUL, which ends each, has come since it was last looked
         * through, or it is line ends alone, a heart-beat.
         */
        private boolean mayHoldFrame(ByteBuffer come) {
            boolean lineEnds = true;
            for (int i = come.position() + lookedThrough; i < come.limit(); i++) {
                byte b = come.get(i);
                if (b == 0) {
                    return true;
                }
                lineEnds &= b == '\n' || b == '\r';
            }
            if (lineEnds && lookedThrough == 0) {
                return true;
            }
            lookedThrough = come.remaining();
            return false;
        }

        /**
         * What has come has been read: it held {@code whole} frames, and {@code rest} bytes of another. Marks the
         * connection when that one has been read too many times.
         */
        private void read(boolean whole, int rest) {
            held = rest;
            lookedThrough = rest;
            if (rest == 0) {
                pieces = 0;
                readings = 0;
            } else {
                pieces = whole ? 1 : pieces;
                readings = whole ? 1 : readings + 1;
                outOfOrder |= readings > MAX_READINGS;
            }
        }

        /**
         * The frames that go on: those before the first that is out of order, which marks the connection, without the
         * heart-beats after its DISCONNECT.
         */
        private List<Message<byte[]>> keep(List<Message<byte[]>> frames) {
            List<Message<byte[]>> kept = new ArrayList<>(frames.size());
            for (Message<byte[]> frame : frames) {
                if (outOfOrder || ended) {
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
     * command has come in too many messages or is too large.
     *
     * @param bytes how much the message holds of commands: 0 for one that is no text or binary message
     */
    void reading(Order order, int bytes, WaitingFrames.Handing handing) throws Exception {
        if (!order.takes(bytes)) {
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
        Order order = READING.get();
        if (order != null && !order.mayHoldFrame(byteBuffer)) {
            return List.of();
        }
        List<Message<byte[]>> frames;
        try {
            WaitingFrames.readsInAll(byteBuffer.remaining());
            frames = super.decode(byteBuffer, partialMessageHeaders);
            ReadingPace.commandsRead(frames.size());
            if (order != null && byteBuffer.hasRemaining()) {
                requireLength(partialMessageHeaders);
            }
            WaitingFrames.countHeaders(frames);
        } catch (WaitingFrames.TooMuchWaiting stopped) {
            return List.of();
        } catch (RuntimeException unreadable) {
            if (order == null) {
                throw unreadable;
            }
            order.outOfOrder = true;
            if (partialMessageHeaders != null) {
                partialMessageHeaders.clear(); // the handler would read the length in them
            }
            log.warn("A client sent a STOMP frame that cannot be read, so its connection is closed: {}",
                    plain(unreadable));
            return List.of();
        }
        if (order == null) {
            return frames;
        }
        List<Message<byte[]>> kept = order.keep(frames);
        order.read(!frames.isEmpty(), byteBuffer.remaining());
        return kept;
    }

    /** Refuses a command not whole yet whose length, when it gives one, is no number or more than it may be. */
    private static void requireLength(@Nullable MultiValueMap<String, String> headers) {
        Integer length = headers == null ? null : StompHeaderAccessor.getContentLength(headers);
        if (length != null && length > MAX_COMMAND) {
            throw new StompConversionException("content-length " + length + " is more than a command may be");
        }
    }

    /** What the error says, in printable ASCII alone (anything else as ?) and at most {@link #LOGGED} characters. */
    static String plain(RuntimeException error) {
        String text = error.getClass().getSimpleName() + ": " + error.getMessage();
        String shown = text.length() > LOGGED ? text.substring(0, LOGGED) + "..." : text;
        return shown.replaceAll("[^ -~]", "?");
    }
}
