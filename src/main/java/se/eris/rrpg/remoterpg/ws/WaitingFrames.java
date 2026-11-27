package se.eris.rrpg.remoterpg.ws;

import org.jspecify.annotations.Nullable;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.messaging.support.MessageHeaderInitializer;
import org.springframework.stereotype.Component;

import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Counts the bytes each WebSocket connection has sent that wait to be handled. A connection's commands are handled one
 * at a time, in the order sent (see WebSocketConfig), so while one waits (for its campaign's turn, say) the others
 * queue behind it, in memory, without end. {@link ParticipantSockets} closes a connection whose waiting frames come to
 * more than {@link #MAX_BYTES}, and the commands it still had waiting are dropped rather than handled.
 * <p>
 * Each WebSocket message's bytes are counted from when it arrives ({@link #receive}) until every command read from it
 * has left the connection's queue, for its handlers (a channel interceptor, {@link #afterSendCompletion}); a message
 * that holds no whole command (the start of one sent in parts, whose bytes STOMP's decoder keeps, up to the size of a
 * message) at once. Each command waiting counts {@link #COMMAND_BYTES} more besides, about what it takes in memory
 * however short it was sent: otherwise a connection could have hundreds of thousands of tiny commands waiting (an
 * {@code ACK} is 6 bytes), each taking a kilobyte. The commands are found as the STOMP handler reads them: it is given
 * this as its header initializer, which marks each command read from the message being received on this thread with
 * that message's {@link Batch}.
 */
@Component
public class WaitingFrames implements ChannelInterceptor, MessageHeaderInitializer {

    /** The most bytes a connection may have waiting to be handled. */
    static final long MAX_BYTES = 4L * 1024 * 1024;
    /** What each command waiting counts besides the bytes it was sent in: about what it takes in memory, at least. */
    static final long COMMAND_BYTES = 1024;

    /** The header that marks a command with the {@link Batch} it was read from. */
    private static final String HEADER = "rrpgWaitingBatch";
    /** The message being received on this thread, while the STOMP handler reads its commands. */
    private static final ThreadLocal<Batch> RECEIVING = new ThreadLocal<>();

    /** What one connection has waiting. */
    static final class Connection {
        private final AtomicLong bytes = new AtomicLong();
        /** Set once the connection is closed for having too much waiting: what it still has waiting is dropped. */
        private volatile boolean dropped;

        /** The bytes the connection has waiting to be handled, its commands counted as {@link #COMMAND_BYTES} each. */
        long waiting() {
            return bytes.get();
        }
    }

    /**
     * One WebSocket message's bytes, counted as waiting until each command read from it has left the queue: held once
     * while it is read, and once by each of its commands, which also count {@link #COMMAND_BYTES} each themselves.
     */
    private static final class Batch {
        private final Connection connection;
        private final long bytes;
        private final AtomicInteger holders = new AtomicInteger(1);

        Batch(Connection connection, long bytes) {
            this.connection = connection;
            this.bytes = bytes;
        }

        /** A command read from the message: it holds the message's bytes, and counts its own. */
        void command() {
            holders.incrementAndGet();
            connection.bytes.addAndGet(COMMAND_BYTES);
        }

        /** A command read from the message has left the queue, or been dropped. */
        void commandDone() {
            connection.bytes.addAndGet(-COMMAND_BYTES);
            release();
        }

        void release() {
            if (holders.decrementAndGet() == 0) {
                connection.bytes.addAndGet(-bytes);
            }
        }
    }

    /** Hands a received message on to the next WebSocket handler, which may fail as a handler may. */
    @FunctionalInterface
    interface Handing {
        void handOn() throws Exception;
    }

    /**
     * Counts the message of {@code bytes} in as the connection's, and hands it on (to the STOMP handler, which reads
     * its commands and queues them); false, handing nothing on, when the connection's waiting frames would then come to
     * more than {@link #MAX_BYTES}, or when they do once its commands have been read (each counts
     * {@link #COMMAND_BYTES} too), or when the connection was found to have too much waiting before. The connection's
     * waiting commands are then dropped, and the connection is to be closed.
     */
    boolean receive(Connection connection, long bytes, Handing handing) throws Exception {
        if (connection.dropped || connection.bytes.addAndGet(bytes) > MAX_BYTES) {
            if (!connection.dropped) {
                connection.bytes.addAndGet(-bytes);
            }
            connection.dropped = true;
            return false;
        }
        Batch batch = new Batch(connection, bytes);
        RECEIVING.set(batch);
        try {
            handing.handOn();
        } finally {
            RECEIVING.remove();
            batch.release();
        }
        if (connection.bytes.get() > MAX_BYTES) {
            connection.dropped = true;
            return false;
        }
        return true;
    }

    /**
     * Marks a command read from the message being received with that message's batch (see the class comment). The
     * STOMP handler asks for no other messages but the DISCONNECT it sends for a closed connection, which goes to the
     * channel too.
     */
    @Override
    public void initHeaders(MessageHeaderAccessor accessor) {
        Batch batch = RECEIVING.get();
        if (batch != null) {
            batch.command();
            accessor.setHeader(HEADER, batch);
        }
    }

    /** Drops a command of a connection closed for having too much waiting, rather than handling it. */
    @Override
    public @Nullable Message<?> preSend(Message<?> message, MessageChannel channel) {
        if (message.getHeaders().get(HEADER) instanceof Batch batch && batch.connection.dropped) {
            batch.commandDone();
            return null;
        }
        return message;
    }

    /** The command has left its connection's queue, for its handlers: it no longer counts as waiting. */
    @Override
    public void afterSendCompletion(Message<?> message, MessageChannel channel, boolean sent,
                                    @Nullable Exception failure) {
        if (message.getHeaders().get(HEADER) instanceof Batch batch) {
            batch.commandDone();
        }
    }
}
