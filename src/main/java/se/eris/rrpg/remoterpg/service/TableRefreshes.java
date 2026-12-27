package se.eris.rrpg.remoterpg.service;

import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.core.task.TaskExecutor;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;

/**
 * Has the sheets of the campaigns that roll on a tables project worked out again after it changed
 * ({@link CharacterSheets#refreshForTables}), away from the request that changed it. A project is gone through once at
 * a time, and rests afterwards for longer than that took ({@link #rest}): what changes meanwhile is gone through
 * together when the rest is over. So however often a public project is changed, the campaigns of others that link to it
 * are kept busy by that for a small part of the time.
 */
@Component
public class TableRefreshes {

    private static final Logger log = LoggerFactory.getLogger(TableRefreshes.class);

    /** How many times as long as it took to go through a project it rests. */
    private static final int REST_TIMES = 10;
    static final Duration SHORTEST_REST = Duration.ofSeconds(1);
    static final Duration LONGEST_REST = Duration.ofMinutes(1);

    private final TaskExecutor executor;
    private final Duration shortestRest;
    /**
     * The projects, and campaigns ({@link #again}), gone through or resting now, and whether each changed since it was
     * last begun.
     */
    private final Map<UUID, Boolean> changedAgain = new HashMap<>();
    /** Open once the server stops. */
    private final CountDownLatch stopping = new CountDownLatch(1);

    @Autowired
    public TableRefreshes(@Qualifier("tableRefreshRuns") TaskExecutor executor) {
        this(executor, SHORTEST_REST);
    }

    TableRefreshes(TaskExecutor executor, Duration shortestRest) {
        this.executor = executor;
        this.shortestRest = shortestRest;
    }

    /**
     * The server stops: no project rests any longer, nor is gone through again. The sheets of one that rested are right
     * when they are next read; a token shows the weapons it had until its character's sheet changes.
     */
    @PreDestroy
    void stop() {
        stopping.countDown();
    }

    /** The project's tables changed, or it was deleted: {@code refresh} is run for it, at once unless it rests. */
    public void changed(UUID projectId, Consumer<UUID> refresh) {
        synchronized (changedAgain) {
            if (changedAgain.computeIfPresent(projectId, (_, _) -> true) != null) {
                return;
            }
            changedAgain.put(projectId, false);
        }
        try {
            executor.execute(() -> run(projectId, refresh));
        } catch (RuntimeException e) {
            forget(projectId);
            throw e;
        }
    }

    /**
     * Has the sheets of a campaign sent once more, at once unless it rests, and then with rests of its own: those it
     * was given may be older than others sent before them (see {@link CharacterSheets#refreshForTables}). Only its own,
     * however long its projects go on changing: the others that link to them are left alone.
     */
    public Consumer<UUID> again(CharacterSheets sheets, Consumer<CharacterSheets.Change> publish) {
        return campaign -> changed(campaign, id -> sheets.refreshCampaign(id, publish, again(sheets, publish)));
    }

    private void run(UUID projectId, Consumer<UUID> refresh) {
        try {
            do {
                long from = System.nanoTime();
                try {
                    refresh.accept(projectId);
                } catch (RuntimeException e) {
                    log.warn("The sheets of the tables project or campaign {} were not all worked out again", projectId,
                            e);
                }
                Duration rest = rest(Duration.ofNanos(System.nanoTime() - from), shortestRest);
                if (stopping.await(rest.toNanos(), TimeUnit.NANOSECONDS)) {
                    forget(projectId);
                    return;
                }
            } while (again(projectId));
        } catch (InterruptedException _) {
            Thread.currentThread().interrupt();
            forget(projectId);
        } catch (Error e) {
            forget(projectId);
            throw e;
        }
    }

    /** How long a project rests that took {@code took} to go through. */
    static Duration rest(Duration took, Duration shortest) {
        Duration rest = took.multipliedBy(REST_TIMES);
        return rest.compareTo(shortest) < 0 ? shortest : rest.compareTo(LONGEST_REST) > 0 ? LONGEST_REST : rest;
    }

    /** Whether the project changed since it was last begun, and is to be gone through again; else it is forgotten. */
    private boolean again(UUID projectId) {
        synchronized (changedAgain) {
            if (Boolean.TRUE.equals(changedAgain.get(projectId))) {
                changedAgain.put(projectId, false);
                return true;
            }
            changedAgain.remove(projectId);
            return false;
        }
    }

    private void forget(UUID projectId) {
        synchronized (changedAgain) {
            changedAgain.remove(projectId);
        }
    }

    /** How many projects are gone through or rest. */
    int projects() {
        synchronized (changedAgain) {
            return changedAgain.size();
        }
    }
}
