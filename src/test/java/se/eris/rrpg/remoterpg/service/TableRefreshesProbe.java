package se.eris.rrpg.remoterpg.service;

import org.springframework.core.task.SyncTaskExecutor;

import java.time.Duration;

/** Gives the tests of other packages what works out sheets again after a tables project changed. */
public final class TableRefreshesProbe {

    private TableRefreshesProbe() {
    }

    /** Goes through a project before the change is answered, and rests hardly at all. */
    public static TableRefreshes atOnce() {
        return new TableRefreshes(new SyncTaskExecutor(), Duration.ofMillis(1), TableRefreshes.LONGEST_STOP);
    }
}
