package se.eris.rrpg.remoterpg;

import se.eris.rrpg.remoterpg.service.FogService;

import java.time.Duration;

import static org.assertj.core.api.Assertions.fail;

/**
 * Automatic fog recalculations run in the background once a change is committed (see FogService#autoRecalculate);
 * a test that looks at the fog after a change waits for them first.
 */
final class AwaitFog {

    private static final Duration TIMEOUT = Duration.ofSeconds(10);

    private AwaitFog() {
    }

    /** Waits until every automatic recalculation asked for so far is done. */
    static void done(FogService fog) {
        long deadline = System.nanoTime() + TIMEOUT.toNanos();
        while (!fog.recalculationsDone()) {
            if (System.nanoTime() > deadline) {
                fail("The automatic fog recalculations did not finish within " + TIMEOUT);
            }
            try {
                Thread.sleep(2);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                fail("Interrupted while waiting for the fog");
            }
        }
    }
}
