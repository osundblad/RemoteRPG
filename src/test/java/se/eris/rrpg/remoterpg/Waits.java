package se.eris.rrpg.remoterpg;

import org.awaitility.core.ConditionFactory;
import org.awaitility.core.ConditionTimeoutException;

import java.time.Duration;
import java.util.concurrent.Callable;

import static org.awaitility.Awaitility.await;

/**
 * Waits for what another thread does, looking every few milliseconds. On the thread that waits, which may be in a
 * transaction the condition asks about (who waits for it, say): Awaitility would look on a thread of its own.
 */
public final class Waits {

    private static final Duration LONG = Duration.ofSeconds(10);
    private static final Duration EVERY = Duration.ofMillis(5);

    private Waits() {
    }

    /** Waits until it is so, ten seconds at most. */
    public static void until(String what, Callable<Boolean> isSo) {
        until(what, LONG, isSo);
    }

    /**
     * Waits until it is so.
     *
     * @throws AssertionError when it is not in time: what is tested may catch every {@link RuntimeException}, as
     *                        Awaitility's own is, and take it for a failure of the database, say
     */
    public static void until(String what, Duration atMost, Callable<Boolean> isSo) {
        try {
            looking(what, atMost).until(isSo);
        } catch (ConditionTimeoutException e) {
            throw new AssertionError("Waited in vain for " + what, e);
        }
    }

    /** Whether it is so within that time; returns as soon as it is. */
    public static boolean within(Duration atMost, Callable<Boolean> isSo) {
        try {
            looking("it", atMost).until(isSo);
            return true;
        } catch (ConditionTimeoutException e) {
            return false;
        }
    }

    private static ConditionFactory looking(String what, Duration atMost) {
        return await(what).pollInSameThread().pollDelay(Duration.ZERO).pollInterval(EVERY).atMost(atMost);
    }
}
