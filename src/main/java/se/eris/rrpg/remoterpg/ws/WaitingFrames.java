package se.eris.rrpg.remoterpg.ws;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.MessageHandler;
import org.springframework.messaging.support.ExecutorChannelInterceptor;
import org.springframework.messaging.support.ExecutorSubscribableChannel;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.messaging.support.MessageHeaderInitializer;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Counts the bytes each WebSocket connection has sent that wait to be handled. A connection's commands are handled one
 * at a time, in the order sent (see WebSocketConfig), so while one waits (for its campaign's turn, say) the others
 * queue behind it, in memory, without end. {@link ParticipantSockets} closes a connection whose waiting frames come to
 * more than {@link #MAX_BYTES}, and the commands it still had waiting are dropped rather than handled.
 * <p>
 * Each WebSocket message's bytes are counted from when it arrives ({@link #receive}) until every command read from it
 * has been handled by each of the channel's handlers ({@link #afterMessageHandled}; it may wait for its campaign's
 * turn on its way), or refused or dropped on its way into the channel ({@link #afterSendCompletion}); a message
 * that holds no whole command (the start of one sent in parts, whose bytes STOMP's decoder keeps, up to the size of a
 * message) at once. Each command waiting counts {@link #COMMAND_BYTES} more besides, about what it takes in memory
 * however short it was sent: otherwise a connection could have hundreds of thousands of tiny commands waiting (an
 * {@code ACK} is 6 bytes), each taking a kilobyte. The commands are found as the STOMP handler reads them: it is given
 * this as its header initializer, which marks each command read from the message being received on this thread with
 * that message's {@link Batch}. Its decoder asks for the headers as soon as it has read a frame's command, so some
 * of those marked never reach the connection's queue (a frame cut short or not well formed, one the handler refuses):
 * once the message has been handed on, each marked command the handler did not queue is counted out (see
 * {@link Batch#settle}). Its commands are counted as they are read, so once a connection's waiting frames come to more
 * than {@link #MAX_BYTES} while a message is read, the rest of the message is not read, and none of it is queued: the
 * decoder ({@link ClientFrames}) reads it as holding no frames.
 * <p>
 * A connection's commands still wait once its socket has closed, and are handled in turn (or dropped, when it was
 * closed for having too much waiting): {@link Connection#closed} says when nothing of it waits any more, so that
 * {@link ParticipantSockets} counts it among the participant's connections until then.
 */
@Component
public class WaitingFrames implements ExecutorChannelInterceptor, MessageHeaderInitializer {

    /** The most bytes a connection may have waiting to be handled. */
    static final long MAX_BYTES = 4L * 1024 * 1024;
    /** What each command waiting counts besides the bytes it was sent in: about what it takes in memory, at least. */
    static final long COMMAND_BYTES = 1024;

    /** The header that marks a command read from a message with its {@link Command}. */
    static final String HEADER = "rrpgWaitingCommand";
    /** The message being received on this thread, while the STOMP handler reads its commands. */
    private static final ThreadLocal<Batch> RECEIVING = new ThreadLocal<>();

    /**
     * Stops the STOMP handler reading a message once its connection's waiting frames come to more than
     * {@link #MAX_BYTES}: its decoder ({@link ClientFrames}) then reads the message as holding no frames. Without a
     * stack trace, as nothing logs it.
     */
    static final class TooMuchWaiting extends RuntimeException {
        TooMuchWaiting() {
            super("Too many commands waiting", null, false, false);
        }
    }

    /** What one connection has waiting. */
    static final class Connection {
        /**
         * What {@link #bytes} holds once the connection is closed and has nothing waiting: far below zero, so that it
         * stays below zero whatever is counted in after (and is refused, see {@link #receive}).
         */
        private static final long DONE = Long.MIN_VALUE / 2;

        private final AtomicLong bytes = new AtomicLong();
        /** Set once the connection is closed for having too much waiting: what it still has waiting is dropped. */
        private volatile boolean dropped;
        /** What to run once the connection is closed and has nothing waiting; set as it closes. */
        private volatile @Nullable Runnable whenDone;

        /** The bytes the connection has waiting to be handled, its commands counted as {@link #COMMAND_BYTES} each. */
        long waiting() {
            return Math.max(0, bytes.get());
        }

        /**
         * The connection's socket has closed: {@code whenDone} runs once nothing of it waits to be handled any more, at
         * once if nothing does, and once only. Nothing more is counted in after that.
         */
        void closed(Runnable whenDone) {
            this.whenDone = whenDone;
            doneIfNothingWaits();
        }

        /** Counts bytes in or out; what is counted out may leave nothing waiting of a closed connection. */
        private long add(long delta) {
            long now = bytes.addAndGet(delta);
            if (now == 0) {
                doneIfNothingWaits();
            }
            return now;
        }

        /**
         * Runs {@link #whenDone} if the connection is closed and nothing waits. Both the closing and the counting out
         * that leaves nothing check here, each after its own write, so that one of them at least sees the other's, and
         * only the one that turns the count from nothing to {@link #DONE} runs it.
         */
        private void doneIfNothingWaits() {
            Runnable done = whenDone;
            if (done != null && bytes.compareAndSet(0, DONE)) {
                done.run();
            }
        }
    }

    /**
     * One WebSocket message's bytes, counted as waiting until each command read from it no longer waits: held once
     * while it is read, and once by each of its commands, which also count {@link #COMMAND_BYTES} each themselves.
     */
    private static final class Batch {
        private final Connection connection;
        private final long bytes;
        private final AtomicInteger holders = new AtomicInteger(1);
        /**
         * The commands read from the message, until it has been settled; only the receiving thread reads and changes
         * it.
         */
        private final ArrayList<Command> read = new ArrayList<>();

        Batch(Connection connection, long bytes) {
            this.connection = connection;
            this.bytes = bytes;
        }

        /** A command read from the message: it holds the message's bytes, and counts its own. */
        Command command(MessageHeaderAccessor accessor) {
            holders.incrementAndGet();
            connection.add(COMMAND_BYTES);
            Command command = new Command(this, accessor);
            read.add(command);
            return command;
        }

        /**
         * Counts out each command read from the message that the STOMP handler did not queue: it sets the heart-beat
         * header on each command as the last thing before queueing it, so a command without one never reached the
         * queue (and none of the channel's interceptors will see it). A command that has reached the channel already
         * (the DISCONNECT the handler sends at once for a connection ended meanwhile, or one sent on from the queue at
         * once) is not looked at: other threads may be changing its headers. Nor is one queued behind others whose
         * headers the queue's thread writes to as it sends it on, before it has reached the channel: when its
         * heart-beat header is not found, whether it has reached the channel is asked again. Then the commands are let
         * go of, with the list's room for them, so that none of them keeps the others' headers while it waits.
         */
        void settle() {
            for (Command command : read) {
                MessageHeaderAccessor accessor = command.accessor;
                command.accessor = null;
                if (!command.reached && accessor != null
                        && accessor.getHeader(SimpMessageHeaderAccessor.HEART_BEAT_HEADER) == null
                        && !command.reached) {
                    command.done();
                }
            }
            read.clear();
            read.trimToSize();
        }

        void release() {
            if (holders.decrementAndGet() == 0) {
                connection.add(-bytes);
            }
        }
    }

    /**
     * One command read from a message, counted out once only: when each of the channel's handlers has handled it, when
     * it is refused or dropped on its way into the channel, or when it was never queued.
     */
    private static final class Command {
        private final Batch batch;
        /** The command's headers, until its message has been settled; only the receiving thread reads and sets it. */
        private @Nullable MessageHeaderAccessor accessor;
        /** Set once the command has reached the channel: it was queued. */
        private volatile boolean reached;
        private final AtomicBoolean done = new AtomicBoolean();
        /**
         * The channel's handlers still to handle the command, less those that have: each handler's task may finish
         * before the sending learns how many there are, so this goes below zero until then.
         */
        private final AtomicInteger handling = new AtomicInteger();
        /** Set once the sending has said how many handlers the command went to. */
        private volatile boolean sentOn;

        Command(Batch batch, @NonNull MessageHeaderAccessor accessor) {
            this.batch = batch;
            this.accessor = accessor;
        }

        /** The command went to that many handlers, each of which may have handled it already. */
        void sentTo(int handlers) {
            // Set before the count: a handler that brings the count to nothing after it sees it
            sentOn = true;
            if (handling.addAndGet(handlers) == 0) {
                done();
            }
        }

        /** One of the channel's handlers has handled the command (or refused it, or failed). */
        void handled() {
            if (handling.decrementAndGet() == 0 && sentOn) {
                done();
            }
        }

        /** The command no longer waits: it no longer counts, nor holds its message's bytes. */
        void done() {
            if (done.compareAndSet(false, true)) {
                batch.connection.add(-COMMAND_BYTES);
                batch.release();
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
     * waiting commands are then dropped, and the connection is to be closed. False too, handing nothing on, for a
     * connection closed with nothing waiting, which counts nothing more in.
     */
    boolean receive(Connection connection, long bytes, Handing handing) throws Exception {
        if (connection.dropped) {
            return false;
        }
        long now = connection.add(bytes);
        if (now < 0) {
            // Closed with nothing waiting: done, and stays so
            return false;
        }
        if (now > MAX_BYTES) {
            connection.add(-bytes);
            connection.dropped = true;
            return false;
        }
        Batch batch = new Batch(connection, bytes);
        RECEIVING.set(batch);
        try {
            handing.handOn();
        } finally {
            RECEIVING.remove();
            batch.settle();
            batch.release();
        }
        if (connection.dropped || connection.bytes.get() > MAX_BYTES) {
            connection.dropped = true;
            return false;
        }
        return true;
    }

    /**
     * Marks a command read from the message being received with that message's batch (see the class comment). The
     * STOMP handler asks for no other messages but the DISCONNECT it sends for a closed connection, which goes to the
     * channel too. Once the connection's waiting frames come to more than {@link #MAX_BYTES}, the connection's
     * waiting commands are dropped and the rest of the message is not read ({@link TooMuchWaiting}); what is read
     * after that (the DISCONNECT for a connection closed meanwhile) goes on unmarked.
     */
    @Override
    public void initHeaders(MessageHeaderAccessor accessor) {
        Batch batch = RECEIVING.get();
        // Once the connection is dropped, what is read goes on unmarked: the DISCONNECT the handler makes if the
        // connection closes on this thread meanwhile reaches the channel and ends the connection there
        if (batch != null && !batch.connection.dropped) {
            accessor.setHeader(HEADER, batch.command(accessor));
            if (batch.connection.bytes.get() > MAX_BYTES) {
                batch.connection.dropped = true;
                throw new TooMuchWaiting();
            }
        }
    }

    /**
     * Marks the command as having reached the channel (see {@link Batch#settle}); drops it, rather than handling it,
     * when its connection was closed for having too much waiting.
     */
    @Override
    public @Nullable Message<?> preSend(Message<?> message, MessageChannel channel) {
        if (message.getHeaders().get(HEADER) instanceof Command command) {
            command.reached = true;
            if (command.batch.connection.dropped) {
                command.done();
                return null;
            }
        }
        return message;
    }

    /**
     * The command has left its connection's queue: sent on to the channel's handlers, it counts until each has handled
     * it (see {@link #afterMessageHandled}); refused or failed on its way, it no longer counts.
     */
    @Override
    public void afterSendCompletion(Message<?> message, MessageChannel channel, boolean sent,
                                    @Nullable Exception failure) {
        if (message.getHeaders().get(HEADER) instanceof Command command) {
            if (sent && failure == null && channel instanceof ExecutorSubscribableChannel handlers) {
                command.sentTo(handlers.getSubscribers().size());
            } else {
                command.done();
            }
        }
    }

    /**
     * One of the channel's handlers is done with the command. The first of the channel's executor interceptors, this
     * hears of every handler's task, however it ended (refused by another interceptor, failed or handled).
     */
    @Override
    public void afterMessageHandled(Message<?> message, MessageChannel channel, MessageHandler handler,
                                    @Nullable Exception failure) {
        if (message.getHeaders().get(HEADER) instanceof Command command) {
            command.handled();
        }
    }
}
