package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.web.server.context.WebServerApplicationContext;
import org.springframework.context.SmartLifecycle;
import org.springframework.core.task.TaskExecutor;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;
import java.util.function.Function;

/**
 * Has the sheets of the campaigns that roll on a tables project worked out again after it changed
 * ({@link CharacterSheets#refreshForTables}), away from the request that changed it. A project is gone through once at
 * a time, and rests afterwards for longer than that took ({@link #rest}): what changes meanwhile is gone through
 * together when the rest is over. So however often a public project is changed, the campaigns of others that link to it
 * are kept busy by that for a small part of the time.
 */
@Component
public class TableRefreshes implements SmartLifecycle {

    private static final Logger log = LoggerFactory.getLogger(TableRefreshes.class);

    /** How many times as long as it took to go through a project it rests. */
    private static final int REST_TIMES = 10;
    static final Duration SHORTEST_REST = Duration.ofSeconds(1);
    static final Duration LONGEST_REST = Duration.ofMinutes(1);
    /** How many campaigns are sent their sheets once more at the same time ({@link #again}). */
    static final int AGAIN_AT_ONCE = 2;
    /** How long a stop waits for the projects that changed while they rested. */
    static final Duration LONGEST_STOP = Duration.ofSeconds(3);

    private final TaskExecutor executor;
    private final Duration shortestRest;
    private final Duration longestStop;
    /**
     * The projects, and campaigns ({@link #again}), gone through or resting now, and whether each changed since it was
     * last begun.
     */
    private final Map<UUID, Boolean> changedAgain = new HashMap<>();
    /** One owner's campaigns have one of these at once, however many they are, so that others' need not wait. */
    private final SharedPlaces<String> againPlaces = new SharedPlaces<>(AGAIN_AT_ONCE, 1);
    /** Open once the server stops. */
    private volatile CountDownLatch stopping = new CountDownLatch(1);
    private volatile boolean running;

    @Autowired
    public TableRefreshes(@Qualifier("tableRefreshRuns") TaskExecutor executor) {
        this(executor, SHORTEST_REST, LONGEST_STOP);
    }

    TableRefreshes(TaskExecutor executor, Duration shortestRest, Duration longestStop) {
        this.executor = executor;
        this.shortestRest = shortestRest;
        this.longestStop = longestStop;
    }

    @Override
    public void start() {
        stopping = new CountDownLatch(1);
        running = true;
    }

    /**
     * The server stops: no project rests any longer, and those that changed while they rested are gone through a last
     * time, so that the tokens' weapons are right when it starts again. What takes longer than {@link #LONGEST_STOP}
     * is left: a token then shows the weapons it had until its character's sheet changes.
     */
    @Override
    public void stop() {
        running = false;
        stopping.countDown();
        long until = System.nanoTime() + longestStop.toNanos();
        synchronized (changedAgain) {
            try {
                for (long left = longestStop.toMillis(); left > 0 && !changedAgain.isEmpty();
                     left = (until - System.nanoTime()) / 1_000_000) {
                    changedAgain.wait(left);
                }
            } catch (InterruptedException _) {
                Thread.currentThread().interrupt();
            }
        }
    }

    @Override
    public boolean isRunning() {
        return running;
    }

    /** Stopped after the web server, whose requests change tables, and before {@code DelayedWrites} writes it all. */
    @Override
    public int getPhase() {
        return WebServerApplicationContext.START_STOP_LIFECYCLE_PHASE - 512;
    }

    /** The project's tables changed, or it was deleted: {@code refresh} is run for it, at once unless it rests. */
    public void changed(UUID projectId, Consumer<UUID> refresh) {
        changed(projectId, refresh, null);
    }

    /** {@code whose}: who running it counts for, in one of the {@link #againPlaces}; null when it needs none. */
    private void changed(UUID projectId, Consumer<UUID> refresh, @Nullable Function<UUID, String> whose) {
        synchronized (changedAgain) {
            if (changedAgain.computeIfPresent(projectId, (_, _) -> true) != null) {
                return;
            }
            changedAgain.put(projectId, false);
        }
        try {
            executor.execute(() -> run(projectId, refresh, whose));
        } catch (RuntimeException e) {
            forget(projectId);
            throw e;
        }
    }

    /**
     * Has the sheets of a campaign sent once more, at once unless it rests, and then with rests of its own: those it
     * was given may be older than others sent before them (see {@link CharacterSheets#refreshForTables}). Only its own,
     * however long its projects go on changing: the others that link to them are left alone. At most {@value
     * #AGAIN_AT_ONCE} campaigns at the same time, each of another owner.
     */
    public Consumer<UUID> again(CharacterSheets sheets, Consumer<CharacterSheets.Change> publish) {
        return campaign -> changed(campaign, id -> sheets.refreshCampaign(id, publish, again(sheets, publish)),
                sheets::whoseWork);
    }

    private void run(UUID projectId, Consumer<UUID> refresh, @Nullable Function<UUID, String> whose) {
        CountDownLatch stop = stopping;
        try {
            do {
                Duration took = goThrough(projectId, refresh, whose);
                stop.await(rest(took, shortestRest).toNanos(), TimeUnit.NANOSECONDS);
            } while (again(projectId));
        } catch (InterruptedException _) {
            Thread.currentThread().interrupt();
            forget(projectId);
        } catch (Error e) {
            forget(projectId);
            throw e;
        }
    }

    /** Runs {@code refresh}, once it has a place if it needs one; returns how long it took without that wait. */
    private Duration goThrough(UUID projectId, Consumer<UUID> refresh, @Nullable Function<UUID, String> whose)
            throws InterruptedException {
        SharedPlaces.Place place = null;
        long from = System.nanoTime();
        try {
            if (whose != null) {
                place = againPlaces.takeWithin(whose.apply(projectId), Duration.ofDays(1));
                if (place == null) {
                    throw new InterruptedException(); // it waits as long as it takes else
                }
                from = System.nanoTime();
            }
            refresh.accept(projectId);
        } catch (RuntimeException e) {
            log.warn("The sheets of the tables project or campaign {} were not all worked out again", projectId, e);
        } finally {
            if (place != null) {
                againPlaces.giveBack(place);
            }
        }
        return Duration.ofNanos(System.nanoTime() - from);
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
            changedAgain.notifyAll();
            return false;
        }
    }

    private void forget(UUID projectId) {
        synchronized (changedAgain) {
            changedAgain.remove(projectId);
            changedAgain.notifyAll();
        }
    }

    /** How many projects are gone through or rest. */
    int projects() {
        synchronized (changedAgain) {
            return changedAgain.size();
        }
    }
}
