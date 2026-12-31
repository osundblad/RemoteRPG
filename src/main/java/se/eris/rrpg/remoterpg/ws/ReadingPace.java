package se.eris.rrpg.remoterpg.ws;

import java.util.function.LongSupplier;

/**
 * How fast what one WebSocket connection sends is read. It may send so many bytes at once and so many a second after
 * that, counted as unpacked, and reading them and handing them on may take so much of the time: the thread that reads
 * the socket of a connection that takes more waits now and then. It also lets other threads run every few
 * milliseconds, as it is a virtual thread, which nothing else makes it do.
 * <p>
 * Used by one thread at a time, as a connection's frames are read one after the other (see
 * {@link PacedUpgradeHandler}).
 */
final class ReadingPace {

    /** How many bytes a connection may send at once: many times what the app sends as it connects. */
    static final long AT_ONCE = 2L * 1024 * 1024;
    /** How many bytes a second it may send after that: many times what the app sends in the busiest play. */
    static final long A_SECOND = 2L * 1024 * 1024;
    /** What each piece read counts besides its bytes, as reading one takes time however short it is, a ping's too. */
    static final long PIECE_BYTES = 1024;

    private static final long MILLISECOND = 1_000_000L;
    private static final long SECOND = 1000 * MILLISECOND;

    /** How long the reading may take at once. */
    static final long WORK_AT_ONCE = 200 * MILLISECOND;
    /** After that, one part in so many of the time: all the connections a participant may have take one processor. */
    static final long WORK_SHARE = ParticipantSockets.MAX_CONNECTIONS;
    /** The most one piece counts as having taken: the machine may have stood still meanwhile. */
    static final long MOST_OF_A_PIECE = 50 * MILLISECOND;
    /** How long the thread reads at most before it lets others run. */
    static final long WITHOUT_A_BREAK = 5 * MILLISECOND;

    private final LongSupplier nanos;
    /** What may be sent now; below zero for what was sent ahead of its time. */
    private long left = AT_ONCE;
    /** How long the reading may take now, in nanoseconds; below zero for what it took ahead of its time. */
    private long workLeft = WORK_AT_ONCE;
    /** Up to when the time has been counted into what is left. */
    private long at;
    /** From when what is read now has taken time. */
    private long since;
    /** When the thread last waited or let others run. */
    private long lastBreak;

    ReadingPace() {
        this(System::nanoTime);
    }

    /** One that reads the time from {@code nanos}, as {@link System#nanoTime} gives it. */
    ReadingPace(LongSupplier nanos) {
        this.nanos = nanos;
        this.at = nanos.getAsLong();
        this.since = at;
        this.lastBreak = at;
    }

    /** The thread begins to read what has come: the time until now was spent waiting for it. */
    void begins() {
        since = nanos.getAsLong();
        lastBreak = since;
    }

    /**
     * Counts a piece of so many bytes, and the time since the one before it; how many nanoseconds to wait before the
     * next is read, 0 for none.
     */
    long taken(long bytes) {
        long now = nanos.getAsLong();
        // No more than what fills both: a connection idle for hours would overflow the product
        long passed = Math.min(now - at, 2 * SECOND);
        at = now;
        left = Math.min(AT_ONCE, left + passed * A_SECOND / SECOND) - bytes;
        workLeft = Math.min(WORK_AT_ONCE, workLeft + passed / WORK_SHARE) - Math.min(now - since, MOST_OF_A_PIECE);
        since = now;
        return Math.max(0, Math.max(-left * SECOND / A_SECOND, -workLeft * WORK_SHARE));
    }

    /** Counts a piece read, of so many bytes, and waits when the connection has taken more than it may. */
    void take(int bytes) {
        pause(taken(bytes + PIECE_BYTES));
    }

    /** The thread has read what had come: what it did after the last piece counts too. */
    void ends() {
        pause(taken(0));
    }

    private void pause(long wait) {
        if (wait > 0) {
            try {
                Thread.sleep(wait / MILLISECOND, (int) (wait % MILLISECOND));
            } catch (InterruptedException _) {
                Thread.currentThread().interrupt();
            }
        } else if (since - lastBreak >= WITHOUT_A_BREAK) {
            Thread.yield();
        } else {
            return;
        }
        begins();
    }
}
