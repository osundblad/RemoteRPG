package se.eris.rrpg.remoterpg.ws;

import org.jspecify.annotations.Nullable;
import org.springframework.util.unit.DataSize;

import java.io.IOException;
import java.util.concurrent.locks.LockSupport;
import java.util.function.LongSupplier;

/**
 * How fast what one WebSocket connection sends is read. It may send so many bytes at once and so many a second after
 * that, counted as unpacked, and the work they make counts against what its participant may take of the server
 * ({@link ReadingWork}): the thread that reads the socket of a connection that takes more waits now and then. It also
 * lets other threads run every few milliseconds, as it is a virtual thread, which nothing else makes it do.
 * <p>
 * Used by one thread at a time, as a connection's frames are read one after the other (see
 * {@link PacedUpgradeHandler}).
 */
final class ReadingPace {

    /**
     * The setting for how many bytes a connection may send at once, and how many a second after that, with what it is
     * unless set: many times what the app sends as it connects, and in the busiest play.
     */
    static final String SETTING = "${rrpg.websocket.read-pace:2MB}";
    /** The largest command (128 KB) takes half a second then; with far less, what it owes might never be made up. */
    private static final DataSize SLOWEST = DataSize.ofKilobytes(256);
    /** More would overflow what is counted, and is no pace. */
    private static final DataSize FASTEST = DataSize.ofGigabytes(1);
    /** What each piece read counts besides its bytes, as reading one takes time however short it is, a ping's too. */
    static final long PIECE_BYTES = 1024;

    private static final long MILLISECOND = 1_000_000L;
    private static final long SECOND = 1000 * MILLISECOND;

    /**
     * What each command read counts as taking besides the time its reading takes, as it is handled later, on another
     * thread: about what the least of them does.
     */
    static final long COMMAND_WORK = 30_000;
    /** The most one piece counts as having taken: the machine may have stood still meanwhile. */
    static final long MOST_OF_A_PIECE = 50 * MILLISECOND;
    /** How long the thread reads at most before it lets others run. */
    static final long WITHOUT_A_BREAK = 5 * MILLISECOND;

    /** How many pieces are still read once the connection's end has begun: what the client sent before it knew. */
    static final int AFTER_THE_END = 32;
    /**
     * And how much work they may be: as much as two pieces count at most, the one being read as the end begins and one
     * more in which the machine stood still, so that the client's answer is still read.
     */
    static final long WORK_AFTER_THE_END = 2 * MOST_OF_A_PIECE;

    /** The attribute of the WebSocket session that holds its pace. */
    static final String ATTRIBUTE = ReadingPace.class.getName();

    /** The pace of the connection whose data is being read on this thread. */
    private static final ThreadLocal<ReadingPace> READING = new ThreadLocal<>();

    private final LongSupplier nanos;
    private final ReadingWork.Share share;
    /** How many bytes may be sent at once, and how many a second after that. */
    private final long pace;
    /** What may be sent now; below zero for what was sent ahead of its time. */
    private long left;
    /** The work of the commands read since the last piece was counted. */
    private long commands;
    /** Up to when the time has been counted into what is left. */
    private long at;
    /** From when what is read now has taken time. */
    private long since;
    /** When the thread last waited or let others run. */
    private long lastBreak;
    /** Whether anything of the connection has been read. */
    private boolean begun;
    /** Set once the connection's end has begun. */
    private volatile boolean ended;
    /** How many pieces have been read since. */
    private int afterTheEnd;
    /** And how much work they were. */
    private long workAfterTheEnd;
    /** The thread that waits before it reads on, if any. */
    private volatile @Nullable Thread waiting;

    /** That of a connection whose participant has the share, and which may send {@code pace} bytes a second. */
    ReadingPace(ReadingWork.Share share, long pace) {
        this(share, pace, System::nanoTime);
    }

    /** One that reads the time from {@code nanos}, as {@link System#nanoTime} gives it. */
    ReadingPace(ReadingWork.Share share, long pace, LongSupplier nanos) {
        this.share = share;
        this.pace = pace;
        this.left = pace;
        this.nanos = nanos;
        this.at = nanos.getAsLong();
        this.since = at;
        this.lastBreak = at;
    }

    /** The bytes a second of the setting; the app does not start with one that is none. */
    static long requirePace(DataSize pace) {
        if (pace.compareTo(SLOWEST) < 0 || pace.compareTo(FASTEST) > 0) {
            throw new IllegalArgumentException("rrpg.websocket.read-pace must be from 256KB to 1GB");
        }
        return pace.toBytes();
    }

    /**
     * Something has come, which this thread is to read. The first time it waits as long as the participant's other
     * connections were to, so that a new one gets nobody round waiting.
     */
    void reads() {
        begins();
        if (!begun) {
            begun = true;
            pause(share.owed());
        }
    }

    /**
     * The end of the connection has begun, on any thread: what has still come of it is not waited for, and only
     * {@link #AFTER_THE_END} pieces of it are read, of {@link #WORK_AFTER_THE_END} together, the client's answer to the close among them. Otherwise its thread
     * and buffers stayed until the time for all of it had come.
     */
    void end() {
        ended = true;
        LockSupport.unpark(waiting);
    }

    /** The thread begins to read what has come: the time until now was spent waiting for it. */
    void begins() {
        since = nanos.getAsLong();
        lastBreak = since;
        READING.set(this);
    }

    /** So many commands have been read, on the thread that reads their connection's data; nothing on any other. */
    static void commandsRead(int count) {
        ReadingPace pace = READING.get();
        if (pace != null) {
            pace.commands += count * COMMAND_WORK;
        }
    }

    /**
     * Counts a piece of so many bytes, and the time since the one before it; how many nanoseconds to wait before the
     * next is read, 0 for none.
     */
    long taken(long bytes) {
        long now = nanos.getAsLong();
        // No more than what fills it: a connection idle for hours would overflow the product
        long passed = Math.min(now - at, 2 * SECOND);
        at = now;
        left = Math.min(pace, left + passed * pace / SECOND) - bytes;
        long work = Math.min(now - since, MOST_OF_A_PIECE) + commands;
        since = now;
        commands = 0;
        if (ended) {
            workAfterTheEnd += work;
        }
        return Math.max(0, Math.max(-left * SECOND / pace, share.done(work)));
    }

    /**
     * Counts a piece read, of so many bytes, and waits when the connection has taken more than it may.
     *
     * @throws IOException when too much has come since the connection's end began: Tomcat then drops it
     */
    void take(int bytes) throws IOException {
        pause(taken(bytes + PIECE_BYTES));
        if (ended && (++afterTheEnd > AFTER_THE_END || workAfterTheEnd > WORK_AFTER_THE_END)) {
            throw new IOException("The client sends on after the connection was closed");
        }
    }

    /** The thread has read what had come: what it did after the last piece counts too. */
    void ends() {
        pause(taken(0));
        READING.remove();
    }

    private void pause(long wait) {
        if (wait > 0 && !ended) {
            waiting = Thread.currentThread();
            long until = System.nanoTime() + wait;
            // Looked at after the thread is known: an end that begins meanwhile sees it, or is seen here
            for (long left = wait; left > 0 && !ended && !Thread.currentThread().isInterrupted();
                 left = until - System.nanoTime()) {
                LockSupport.parkNanos(this, left);
            }
            waiting = null;
        } else if (since - lastBreak >= WITHOUT_A_BREAK) {
            Thread.yield();
        } else {
            return;
        }
        begins();
    }
}
