package se.eris.rrpg.remoterpg;

import org.awaitility.Awaitility;
import org.awaitility.core.ConditionFactory;

import java.time.Duration;

/**
 * Awaitility's {@code await()}, looking every few milliseconds. Its own first looks after 100 ms, however soon what a
 * test waits for has happened, which made a test that waits once for each of several connections take over a second.
 */
public final class QuickWaits {

    private static final Duration INTERVAL = Duration.ofMillis(5);

    private QuickWaits() {
    }

    /** What the test waits for, given to the condition returned. */
    public static ConditionFactory await() {
        return Awaitility.await().pollInterval(INTERVAL);
    }
}
