package se.eris.rrpg.remoterpg.service;

import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.function.LongSupplier;

/**
 * How often a participant may do something: a number of times at once, and once more each interval after that. Kept in
 * this server's memory (see "One instance" in CLAUDE.md); {@link #forget} drops those who are no longer held back.
 */
public final class Pace {

    private final int burst;
    private final long intervalMillis;
    private final LongSupplier clock;
    /**
     * For each participant, when all they did will have been paid back: each time adds the interval, from now at the
     * earliest, and once more is too often while that would be more than the burst ahead.
     */
    private final ConcurrentMap<UUID, Long> paidAt = new ConcurrentHashMap<>();

    public Pace(int burst, long intervalMillis, LongSupplier clock) {
        this.burst = burst;
        this.intervalMillis = intervalMillis;
        this.clock = clock;
    }

    /** Whether the participant may do it now, counted as {@code times} times; when not, it costs them nothing. */
    public boolean allow(UUID participantId, int times) {
        long owed = times * intervalMillis;
        long now = clock.getAsLong();
        boolean[] allowed = {false};
        paidAt.compute(participantId, (_, paid) -> {
            long from = paid == null ? now : Math.max(paid, now);
            if (from + owed - now > burst * intervalMillis) {
                return paid;
            }
            allowed[0] = true;
            return from + owed;
        });
        return allowed[0];
    }

    /** Forgets the participants who have paid all back, so there is not an entry for everybody there has been. */
    public void forget() {
        long now = clock.getAsLong();
        paidAt.values().removeIf(paid -> paid <= now);
    }

    /** How many participants are kept, for tests. */
    public int kept() {
        return paidAt.size();
    }
}
