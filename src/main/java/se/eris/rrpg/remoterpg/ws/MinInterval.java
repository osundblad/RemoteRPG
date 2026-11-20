package se.eris.rrpg.remoterpg.ws;

import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.function.LongSupplier;

/**
 * Lets something happen at most once per interval for each key (a participant, a campaign, a drag): what comes sooner
 * after the last time it was let through is not. Kept in this server's memory; {@link #forgetOlderThan} drops keys not
 * seen for a while, so there is not an entry for every key there has ever been.
 *
 * @param <K> what the interval is counted per
 */
final class MinInterval<K> {

    private final long intervalMillis;
    private final LongSupplier clock;
    private final ConcurrentMap<K, Long> last = new ConcurrentHashMap<>();

    MinInterval(long intervalMillis, LongSupplier clock) {
        this.intervalMillis = intervalMillis;
        this.clock = clock;
    }

    /** Whether to let it through for the key now; if so, the interval starts again. */
    boolean allow(K key) {
        long now = clock.getAsLong();
        boolean[] allowed = {false};
        last.compute(key, (_, previous) -> {
            if (previous != null && now - previous < intervalMillis) {
                return previous;
            }
            allowed[0] = true;
            return now;
        });
        return allowed[0];
    }

    /** Forgets the key, so the next time is let through. */
    void forget(K key) {
        last.remove(key);
    }

    /** Whether the key was let through within the last {@code millis}. */
    boolean seenWithin(K key, long millis) {
        Long at = last.get(key);
        return at != null && at >= clock.getAsLong() - millis;
    }

    /** Forgets the keys last let through longer ago than {@code millis}. */
    void forgetOlderThan(long millis) {
        long cutoff = clock.getAsLong() - millis;
        last.values().removeIf(at -> at < cutoff);
    }

    /** How many keys are kept, for tests. */
    int size() {
        return last.size();
    }
}
