package se.eris.rrpg.remoterpg;

import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.LightService;

import java.time.Duration;

import static org.awaitility.Awaitility.await;

/**
 * Automatic fog recalculations run in the background once a change is committed (see FogService#autoRecalculate);
 * a test that looks at the fog after a change waits for them first.
 */
public final class AwaitFog {

    private static final Duration TIMEOUT = Duration.ofSeconds(10);

    private AwaitFog() {
    }

    /** Waits until every automatic recalculation asked for so far is done. */
    public static void done(FogService fog) {
        await("the automatic fog recalculations").atMost(TIMEOUT).pollInterval(Duration.ofMillis(2))
                .until(fog::recalculationsDone);
    }

    /**
     * Waits until the fog recalculations and the light updates asked for so far are done, those of the test classes
     * that ran before in the shared context ({@link ApplicationTest}) too: for a test that counts what reaches the
     * database, which would otherwise count theirs.
     */
    static void backgroundDone(FogService fog, LightService lights) {
        done(fog);
        await("the light updates").atMost(TIMEOUT).pollInterval(Duration.ofMillis(2)).until(lights::updatesDone);
        done(fog);
    }
}
