package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.store.CampaignOrder;

import java.time.Duration;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CancellationException;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.Executor;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.function.Function;
import java.util.function.Supplier;

/**
 * The threads that work out what is in view and what is lit. A run in the background and a request are on virtual
 * threads, where waiting takes nothing from anybody but calculating would, as they all share a few processors: so the
 * calculation itself always goes to one of the threads here. Maps that take long, those with very many walls and very
 * many PCs or lights together, have threads of their own: those that look it, and those that turn out not to be done in
 * {@link #MOST_ORDINARY}, which are begun again there. Maps as people make them are far from it.
 * <p>
 * A run that changes its campaign needs two things others wait for: a place among those few threads, and the campaign's
 * turn, which the players' commands need too. It never waits long for the turn while it has a place, nor for a place
 * while it has the turn, but where the turn is waited for all the time (see {@link #inTurn}).
 */
@Component
public class FogThreads {

    /** How many of the threads for the background there are, and of those for the heavy maps. */
    public static final int AT_ONCE = 2;
    /** How many of the threads for what requests ask for there are. */
    public static final int REQUESTS_AT_ONCE = Math.max(2, Runtime.getRuntime().availableProcessors() / 2);
    /** How long something is worked out with the threads that are not for heavy maps, before the map is one. */
    private static final Duration MOST_ORDINARY = Duration.ofMillis(300);

    /**
     * From how much on a map is heavy, as fields of vision times the lines each has to be worked out among: some fifty
     * among as many walls as a map may have.
     */
    private static final int HEAVY = 150_000;
    /** How many lines an object that blocks the view or is darkness counts as: a round one has 24 sides, others 4. */
    private static final int LINES_OF_AN_OBJECT = 10;
    /** What a field of vision takes without a wall anywhere, its cells on the map too, in lines. */
    private static final int LINES_OF_NOTHING = 1000;
    /** What it takes a PC to look at the walls by the light of one lamp, in fields of vision among them. */
    private static final int BY_LAMPLIGHT = 2;
    /**
     * How long a run waits for its campaign's turn with a place, or for a place with the turn: many times what a
     * command takes. Each time neither came that much longer the next.
     */
    private static final Duration MOMENT = Duration.ofMillis(100);
    /** At which try a run that has the turn waits for a place without a limit, so that it gets there. */
    private static final int LAST_TRY = 3;
    private static final Duration AS_LONG_AS_IT_TAKES = Duration.ofDays(1);

    private final Executor runs;
    private final Places background;
    private final Places requests;
    private final Places heavy;
    private final CampaignOrder turns;
    private final Duration mostOrdinary;

    @Autowired
    FogThreads(@Qualifier("fogRuns") Executor runs, @Qualifier("fogExecutor") Executor background,
               @Qualifier("fogRequestExecutor") Executor requests, @Qualifier("heavyFogExecutor") Executor heavy,
               CampaignOrder turns) {
        this(runs, background, requests, heavy, turns, MOST_ORDINARY);
    }

    FogThreads(Executor runs, Executor background, Executor requests, Executor heavy, CampaignOrder turns,
               Duration mostOrdinary) {
        this.runs = runs;
        this.background = new Places(background, AT_ONCE);
        this.requests = new Places(requests, REQUESTS_AT_ONCE);
        this.heavy = new Places(heavy, AT_ONCE);
        this.turns = turns;
        this.mostOrdinary = mostOrdinary;
    }

    /** {@link #MOST_ORDINARY}. */
    Duration mostOrdinary() {
        return mostOrdinary;
    }

    /** What runs in the background are given to: they may wait there, and have what they work out done by others. */
    Executor runs() {
        return runs;
    }

    /**
     * Whether what so many PCs see and so many lamps light, among so many walls and the objects, looks to take long. In
     * the light of lamps each PC looks at the walls by each of them. How the walls lie counts too, but is not known
     * here.
     */
    static boolean isHeavy(int eyes, int lamps, int walls, List<MapObjectDto> objects) {
        long lines = walls + LINES_OF_AN_OBJECT
                * objects.stream().filter(o -> o.blocksVision() || o.darkness()).count();
        return (eyes + lamps) * (lines + LINES_OF_NOTHING) + (long) eyes * lamps * lines * BY_LAMPLIGHT > HEAVY;
    }

    /** A run in the background that changes its campaign, in a transaction of its own. */
    @FunctionalInterface
    interface Run {

        /**
         * Does it, with a place among the threads for heavy maps or among the others, for {@link #calculate}. False
         * when it has none for a heavy map and needs one: then nothing has changed, and it is done again with that.
         */
        boolean done(boolean isHeavy);
    }

    /** What came of trying to do a {@link Run}. */
    private enum Outcome { DONE, IS_HEAVY, NOT_YET }

    /**
     * Has {@code run} done on this thread, in the campaign's turn and with a place among the threads that calculate. It
     * waits for a place without the turn, so the campaign's players play on meanwhile. When somebody else has the turn
     * for longer than a moment it gives the place to others, waits for the turn, and then for a place for a moment.
     * When neither has come twice, the campaign's turn has a long line already: then it keeps the turn without a limit
     * until a place comes, which it does once those of the other campaigns that asked before it are done. So the
     * players' fog never stays as it was for good.
     *
     * @throws CancellationException when the thread is interrupted, as the server stops: the run is not done
     */
    void inTurn(UUID campaignId, Run run) {
        if (!inTurn(background, campaignId, run, false)) {
            inTurn(heavy, campaignId, run, true);
        }
    }

    /** False when the run needs a place for a heavy map and this is none. */
    private boolean inTurn(Places places, UUID campaignId, Run run, boolean isHeavy) {
        places.running.lock(campaignId);
        try {
            for (int tries = 1; !Thread.currentThread().isInterrupted(); tries++) {
                Duration moment = MOMENT.multipliedBy(Math.min(tries, LAST_TRY));
                Outcome outcome = placeFirst(places, campaignId, moment, run, isHeavy);
                if (outcome == Outcome.NOT_YET) {
                    outcome = turnFirst(places, campaignId, tries < LAST_TRY ? moment : AS_LONG_AS_IT_TAKES, run,
                            isHeavy);
                }
                if (outcome != Outcome.NOT_YET) {
                    return outcome == Outcome.DONE;
                }
            }
        } finally {
            places.running.unlock(campaignId);
        }
        throw new CancellationException("The server stops");
    }

    private Outcome placeFirst(Places places, UUID campaignId, Duration moment, Run run, boolean isHeavy) {
        places.free.acquireUninterruptibly();
        try {
            if (!turns.tryLock(campaignId, moment)) {
                return Outcome.NOT_YET;
            }
            try {
                return outcome(run, isHeavy);
            } finally {
                turns.unlock(campaignId);
            }
        } finally {
            places.free.release();
        }
    }

    private Outcome turnFirst(Places places, UUID campaignId, Duration most, Run run, boolean isHeavy) {
        turns.lock(campaignId);
        try {
            if (!places.freeWithin(most)) {
                return Outcome.NOT_YET;
            }
            try {
                return outcome(run, isHeavy);
            } finally {
                places.free.release();
            }
        } finally {
            turns.unlock(campaignId);
        }
    }

    private static Outcome outcome(Run run, boolean isHeavy) {
        return run.done(isHeavy) ? Outcome.DONE : Outcome.IS_HEAVY;
    }

    /**
     * What {@code work} gives, for a {@link Run} that has a place. It is done on another thread, while this one waits:
     * so it has nothing of the transaction, and must be a calculation alone.
     */
    <T> T calculate(boolean isHeavy, Supplier<T> work) {
        return (isHeavy ? heavy : background).calculate(work);
    }

    /** As {@link #calculate}, for a run in the background without the campaign's turn: it waits for a place here. */
    <T> T inBackground(UUID campaignId, boolean isHeavy, Supplier<T> work) {
        return (isHeavy ? heavy : background).inPlace(campaignId, work);
    }

    /** As {@link #inBackground}, for a request. */
    <T> T onRequest(UUID campaignId, boolean isHeavy, Supplier<T> work) {
        return (isHeavy ? heavy : requests).inPlace(campaignId, work);
    }

    /** What came of a calculation with a limit to its time: all there is, or only what it came to when not whole. */
    record Result<T>(T value, boolean whole) {
    }

    /**
     * As {@link #inBackground}, for what may take long without looking it: {@code work} is given how long it may take,
     * and begins again as that of a heavy map, with {@code most}, when {@link #MOST_ORDINARY} was not enough.
     */
    <T> T inBackground(UUID campaignId, boolean looksHeavy, Duration most, Function<Duration, Result<T>> work) {
        return within(background, campaignId, looksHeavy, most, work);
    }

    /** As {@link #inBackground(UUID, boolean, Duration, Function)}, for a request. */
    <T> T onRequest(UUID campaignId, boolean looksHeavy, Duration most, Function<Duration, Result<T>> work) {
        return within(requests, campaignId, looksHeavy, most, work);
    }

    /**
     * As {@link #onRequest(UUID, boolean, Duration, Function)}, for a request that has its campaign's turn, for which
     * the campaign's commands wait: so it is not behind what else of the campaign waits for a place.
     */
    <T> T onRequestInTurn(boolean looksHeavy, Duration most, Function<Duration, Result<T>> work) {
        return within(requests, null, looksHeavy, most, work);
    }

    /** {@code campaignId}: whose other calculations it is behind, null for none. */
    private <T> T within(Places ordinary, @Nullable UUID campaignId, boolean looksHeavy, Duration most,
                         Function<Duration, Result<T>> work) {
        if (!looksHeavy) {
            Result<T> result = ordinary.inPlace(campaignId, () -> work.apply(mostOrdinary));
            if (result.whole()) {
                return result.value();
            }
        }
        return heavy.inPlace(campaignId, () -> work.apply(most)).value();
    }

    /**
     * A few threads, with a place for each, given in the order they were asked for. A campaign has one at a time for
     * its {@link Run}s, one for a request that has its turn, and one for the rest (its light, and what other requests
     * ask for), and one of each that waits, so that the campaigns share the threads. Those that may have the turn while
     * they wait are not behind the rest.
     */
    private static final class Places {

        private final Executor threads;
        private final Semaphore free;
        /** The campaigns with a {@link Run} under way here. Waited for with neither a place nor the turn. */
        private final CampaignOrder running = new CampaignOrder();
        /** The campaigns with something else worked out here, or waiting for a place for it. */
        private final CampaignOrder rest = new CampaignOrder();

        private Places(Executor threads, int atOnce) {
            this.threads = threads;
            this.free = new Semaphore(atOnce, true);
        }

        /** Takes a place if one comes within {@code most}. */
        private boolean freeWithin(Duration most) {
            try {
                return free.tryAcquire(most.toNanos(), TimeUnit.NANOSECONDS);
            } catch (InterruptedException _) {
                Thread.currentThread().interrupt();
                return false;
            }
        }

        /** What {@code work} gives, with a place, behind the rest of {@code campaignId} unless that is null. */
        private <T> T inPlace(@Nullable UUID campaignId, Supplier<T> work) {
            if (campaignId == null) {
                return inPlace(work);
            }
            rest.lock(campaignId);
            try {
                return inPlace(work);
            } finally {
                rest.unlock(campaignId);
            }
        }

        private <T> T inPlace(Supplier<T> work) {
            free.acquireUninterruptibly();
            try {
                return calculate(work);
            } finally {
                free.release();
            }
        }

        private <T> T calculate(Supplier<T> work) {
            try {
                return CompletableFuture.supplyAsync(work, threads).join();
            } catch (CompletionException e) {
                if (e.getCause() instanceof RuntimeException cause) {
                    throw cause;
                }
                throw e;
            }
        }
    }
}
