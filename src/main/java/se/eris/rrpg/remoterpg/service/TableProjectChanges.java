package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

/**
 * How many times each tables project was changed since the server started, counted in memory: what is kept read of a
 * project ({@link ParsedTables}) is told to be current by its count, without asking the database for the project.
 * Every change to a project, its tables or its forms is told here ({@link GeneratorService} makes them all), and
 * counts once it has committed.
 */
@Component
class TableProjectChanges {

    private final ConcurrentMap<UUID, Long> counts = new ConcurrentHashMap<>();

    /** How many times the project was changed. Taken before the project is read, and kept with what was read. */
    long of(UUID projectId) {
        return counts.getOrDefault(projectId, 0L);
    }

    /**
     * The project, its tables or its forms change in the transaction under way, or it is deleted: counted once that
     * has committed (at once without one), so that what was read before it is no longer taken for current.
     */
    void changed(UUID projectId) {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    count(projectId);
                }
            });
        } else {
            count(projectId);
        }
    }

    private void count(UUID projectId) {
        counts.merge(projectId, 1L, Long::sum);
    }
}
