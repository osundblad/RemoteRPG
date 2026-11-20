package se.eris.rrpg.remoterpg.service;

import java.time.Duration;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.LongSupplier;

/**
 * How many times something looked up for one key (a campaign) found nothing, within a window of time: past the limit,
 * {@link #exhausted} says so until the oldest miss leaves the window. Kept in this server's memory, as the join
 * throttle is.
 */
final class MissLimit {

    private final int limit;
    private final long windowMillis;
    private final LongSupplier clock;
    private final Map<UUID, Deque<Long>> misses = new ConcurrentHashMap<>();

    MissLimit(int limit, Duration window, LongSupplier clock) {
        this.limit = limit;
        this.windowMillis = window.toMillis();
        this.clock = clock;
    }

    /** Whether the key has missed {@code limit} times within the window. */
    boolean exhausted(UUID key) {
        Deque<Long> times = misses.get(key);
        if (times == null) {
            return false;
        }
        synchronized (times) {
            dropOld(times);
            if (times.isEmpty()) {
                misses.remove(key, times);
            }
            return times.size() >= limit;
        }
    }

    /** Counts a miss for the key. */
    void miss(UUID key) {
        Deque<Long> times = misses.computeIfAbsent(key, _ -> new ArrayDeque<>());
        synchronized (times) {
            dropOld(times);
            times.addLast(clock.getAsLong());
        }
    }

    private void dropOld(Deque<Long> times) {
        long since = clock.getAsLong() - windowMillis;
        while (!times.isEmpty() && times.peekFirst() <= since) {
            times.removeFirst();
        }
    }
}
