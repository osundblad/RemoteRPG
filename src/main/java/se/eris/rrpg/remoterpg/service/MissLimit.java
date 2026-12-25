package se.eris.rrpg.remoterpg.service;

import java.time.Duration;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.function.LongSupplier;

/**
 * How many times something looked up for one key (a campaign) found nothing, or a user added a way to sign in, within a
 * window of time: past the limit, {@link #exhausted} says so until the oldest miss leaves the window. Kept in this
 * server's memory, as the join throttle is.
 */
final class MissLimit {

    private final int limit;
    private final long windowMillis;
    private final LongSupplier clock;
    private final ConcurrentMap<UUID, Deque<Long>> misses;

    MissLimit(int limit, Duration window, LongSupplier clock) {
        this(limit, window, clock, new ConcurrentHashMap<>());
    }

    /** Keeps the misses in {@code misses}, which a test can make look at a key in the middle of counting a miss. */
    MissLimit(int limit, Duration window, LongSupplier clock, ConcurrentMap<UUID, Deque<Long>> misses) {
        this.limit = limit;
        this.windowMillis = window.toMillis();
        this.clock = clock;
        this.misses = misses;
    }

    /**
     * Whether the key has missed {@code limit} times within the window. Each key's misses are looked at and changed
     * within the map's own lock of the key, so a miss counted meanwhile is never dropped with the list it went into.
     */
    boolean exhausted(UUID key) {
        boolean[] exhausted = {false};
        misses.computeIfPresent(key, (_, times) -> {
            dropOld(times);
            exhausted[0] = times.size() >= limit;
            return times.isEmpty() ? null : times;
        });
        return exhausted[0];
    }

    /** Counts a miss for the key. */
    void miss(UUID key) {
        misses.compute(key, (_, times) -> {
            Deque<Long> counted = times == null ? new ArrayDeque<>() : times;
            dropOld(counted);
            counted.addLast(clock.getAsLong());
            return counted;
        });
    }

    private void dropOld(Deque<Long> times) {
        long since = clock.getAsLong() - windowMillis;
        while (!times.isEmpty() && times.peekFirst() <= since) {
            times.removeFirst();
        }
    }
}
