package se.eris.rrpg.remoterpg.service;

import java.time.Duration;
import java.util.List;
import java.util.function.BooleanSupplier;

/**
 * Sends a message once more when it could not be sent, as whoever takes it may be out of reach for a moment or have had
 * enough of them for now. Made on a virtual thread of its own, which it holds while it waits; a restart ends it.
 */
final class Attempts {

    /** How long is waited before each further attempt: for more than a day, after which a day's quota is a new one. */
    static final List<Duration> WAITS = List.of(Duration.ofSeconds(30), Duration.ofMinutes(5), Duration.ofHours(1),
            Duration.ofHours(6), Duration.ofHours(20));

    /** The same for a message that is of no use much later. */
    static final List<Duration> SOON = WAITS.subList(0, 2);

    private Attempts() {
    }

    /**
     * Tries until {@code once} says that there is no more to do, or {@code wanted} that it is not to be sent any more,
     * at most once more than there are waits. Returns false when it gave up: the last attempt failed too.
     */
    static boolean make(BooleanSupplier once, BooleanSupplier wanted, List<Duration> waits) {
        try {
            for (Duration wait : waits) {
                if (!wanted.getAsBoolean() || once.getAsBoolean()) {
                    return true;
                }
                Thread.sleep(wait);
            }
            return !wanted.getAsBoolean() || once.getAsBoolean();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return true;
        }
    }
}
