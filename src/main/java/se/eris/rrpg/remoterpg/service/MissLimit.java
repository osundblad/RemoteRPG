package se.eris.rrpg.remoterpg.service;

import java.time.Duration;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Deque;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.LongSupplier;

/**
 * How many times something looked up for one key (a campaign) found nothing, or a way to sign in was added, within a
 * window of time: past the limit, {@link #exhausted} says so until the oldest miss leaves the window. Kept in this
 * server's memory, as the join throttle is.
 */
final class MissLimit {

    private final int limit;
    private final long windowMillis;
    private final LongSupplier clock;
    private final ConcurrentMap<UUID, Deque<Long>> misses;
    /** When the keys whose misses have all left the window were last let go. */
    private final AtomicLong sweptAt;

    MissLimit(int limit, Duration window, LongSupplier clock) {
        this(limit, window, clock, new ConcurrentHashMap<>());
    }

    /** Keeps the misses in {@code misses}, which a test can make look at a key in the middle of counting a miss. */
    MissLimit(int limit, Duration window, LongSupplier clock, ConcurrentMap<UUID, Deque<Long>> misses) {
        this.limit = limit;
        this.windowMillis = window.toMillis();
        this.clock = clock;
        this.misses = misses;
        this.sweptAt = new AtomicLong(clock.getAsLong());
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
        sweep();
    }

    /**
     * Counts a miss for each of the keys before it is known to be one, unless one of them has had its {@code limit}
     * already: then none is counted, and the answer is false. Asking and counting are one step for each key, so that
     * any number of tries at once stay within the limit. Whoever finds something after all gives the tries back.
     */
    boolean take(Collection<UUID> keys) {
        List<UUID> taken = new ArrayList<>();
        for (UUID key : keys) {
            if (!take(key)) {
                giveBack(taken);
                return false;
            }
            taken.add(key);
        }
        sweep();
        return true;
    }

    private boolean take(UUID key) {
        boolean[] taken = {false};
        misses.compute(key, (_, times) -> {
            Deque<Long> counted = times == null ? new ArrayDeque<>() : times;
            dropOld(counted);
            taken[0] = counted.size() < limit;
            if (taken[0]) {
                counted.addLast(clock.getAsLong());
            }
            return counted;
        });
        return taken[0];
    }

    /** Takes the latest miss of each of the keys away: one that {@link #take} counted, and that was none. */
    void giveBack(Collection<UUID> keys) {
        keys.forEach(key -> misses.computeIfPresent(key, (_, times) -> {
            times.pollLast();
            return times.isEmpty() ? null : times;
        }));
    }

    /** Lets go, once a window, of the keys nobody asks about any more. */
    private void sweep() {
        long now = clock.getAsLong();
        long last = sweptAt.get();
        if (now - last >= windowMillis && sweptAt.compareAndSet(last, now)) {
            misses.keySet().forEach(this::exhausted);
        }
    }

    /** How many keys are kept. */
    int size() {
        return misses.size();
    }

    private void dropOld(Deque<Long> times) {
        long since = clock.getAsLong() - windowMillis;
        while (!times.isEmpty() && times.peekFirst() <= since) {
            times.removeFirst();
        }
    }
}
