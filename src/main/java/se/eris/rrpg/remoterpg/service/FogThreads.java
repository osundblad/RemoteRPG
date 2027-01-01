package se.eris.rrpg.remoterpg.service;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.store.CampaignOrder;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.time.Duration;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CancellationException;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executor;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Function;
import java.util.function.Supplier;
import java.util.function.UnaryOperator;

/**
 * The threads that work out what is in view and what is lit. A run in the background and a request are on virtual
 * threads, where waiting takes nothing from anybody but calculating would, as they all share a few processors: so the
 * calculation itself always goes to one of the threads here. Maps that take long, those with very many walls and very
 * many PCs or lights together, have threads of their own: those that look it, and those that turn out not to be done in
 * {@link #MOST_ORDINARY}, which are begun again there. Maps as people make them are far from it.
 * <p>
 * A run that changes its campaign needs two things others wait for: a place among those few threads, and the campaign's
 * turn, which the players' commands need too. It never waits long for a place while it has the turn, and for the turn
 * while it has a place only where that is waited for all the time (see {@link #inTurn}).
 */
@Slf4j
@Component
public class FogThreads {

    /** How many of the threads for the background there are, and of those for the heavy maps. */
    public static final int AT_ONCE = 2;
    /** How many of the threads for what requests ask for there are. */
    public static final int REQUESTS_AT_ONCE = Math.max(2, Runtime.getRuntime().availableProcessors() / 2);
    /** How long something is worked out with the threads that are not for heavy maps, before the map is one. */
    static final Duration MOST_ORDINARY = Duration.ofMillis(300);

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
     * command takes. Each time neither came longer the next, up to the limits below: ten times as
     * long for the turn, as whoever tries again is last in the line for a place, and twice as long for a place.
     */
    private static final Duration MOMENT = Duration.ofMillis(100);
    private static final int LONGER_FOR_THE_TURN = 10;
    private static final int LONGER_WITH_THE_TURN = 2;
    /**
     * The longest a run waits for the turn with a place, which it is counted as having meanwhile. Turns are given in
     * the order they were asked for, so it comes unless the line is longer than this.
     */
    static final Duration MOST_FOR_THE_TURN = Duration.ofSeconds(3);
    /** The longest anything waits for a place with the turn, as the whole campaign waits with it. */
    static final Duration MOST_WITH_THE_TURN = Duration.ofSeconds(1);
    /**
     * As {@link #MOST_WITH_THE_TURN}, for what nobody works out later: somewhat more than a heavy map may take, so that
     * one of others' ends meanwhile.
     */
    static final Duration MOST_WHEN_NOT_LATER = Duration.ofMillis(2500);
    /** How long a run tries before it is logged that the fog of its campaign is late. */
    private static final Duration LATE = Duration.ofSeconds(30);

    /** Who the campaigns without an owner count for, together. */
    static final UUID NOBODY = new UUID(0, 0);

    private final Executor runs;
    private final Places background;
    private final Places requests;
    private final Places heavy;
    private final CampaignOrder turns;
    private final Duration mostOrdinary;
    private final Duration late;
    /** Those with a run that waits longer than a moment for the turn with a place: one at a time for each. */
    private final Set<UUID> patient = ConcurrentHashMap.newKeySet();
    /** Who the time that a campaign has a thread is counted for (see {@link SharedPlaces}). */
    private final UnaryOperator<UUID> payer;

    @Autowired
    FogThreads(@Qualifier("fogRuns") Executor runs, @Qualifier("fogExecutor") Executor background,
               @Qualifier("fogRequestExecutor") Executor requests, @Qualifier("heavyFogExecutor") Executor heavy,
               CampaignOrder turns, PlayState state, RrpgAuthProperties auth) {
        this(runs, background, requests, heavy, turns, MOST_ORDINARY,
                campaignId -> payer(state, auth.requireSignIn(), campaignId));
    }

    FogThreads(Executor runs, Executor background, Executor requests, Executor heavy, CampaignOrder turns,
               Duration mostOrdinary, UnaryOperator<UUID> payer) {
        this(runs, background, requests, heavy, turns, mostOrdinary, payer, LATE);
    }

    /** {@code late}: {@link #LATE}. */
    FogThreads(Executor runs, Executor background, Executor requests, Executor heavy, CampaignOrder turns,
               Duration mostOrdinary, UnaryOperator<UUID> payer, Duration late) {
        this.late = late;
        this.payer = payer;
        this.runs = runs;
        this.background = new Places(background, AT_ONCE);
        this.requests = new Places(requests, REQUESTS_AT_ONCE);
        this.heavy = new Places(heavy, AT_ONCE);
        this.turns = turns;
        this.mostOrdinary = mostOrdinary;
    }

    /**
     * The user whose campaign it is, so that who has many has no more of the threads than who has one. Those without an
     * owner share as if they were one user's where people sign in ({@code signIn}), as their owners left them; without
     * the gate nobody owns any, and each counts for itself.
     */
    private static UUID payer(PlayState state, boolean signIn, UUID campaignId) {
        UUID owner = state.ownerIfInMemory(campaignId, signIn ? NOBODY : campaignId);
        return owner == null ? campaignId : owner;
    }

    /**
     * Who the time of a place is counted for: a user, and whether it was waited for with a campaign's turn. The whole
     * campaign waits for such a one, so it is not behind the time that the loads of its boards have had, nor the runs
     * that waited for a place first; only behind what else was waited for with the turn.
     */
    private record Share(UUID payer, boolean withTurn) {
    }

    private Share share(UUID campaignId, boolean withTurn) {
        return new Share(payer.apply(campaignId), withTurn);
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
     * When neither has come it waits longer each time, for the turn more than for a place: up to
     * {@link #MOST_FOR_THE_TURN}, in which the longest line there is for a turn goes by, and {@link #MOST_WITH_THE_TURN}.
     * So the table does not stand still for its fog, which comes however busy it is, unless the line for the turn stays
     * longer than that and others want every place all the time, which is logged. Of the runs of one owner's campaigns
     * only one at a time waits longer than a moment for the turn with a place, so that they keep few from others.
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
        // Before the wait, as in inPlace
        Share waiting = share(campaignId, false);
        Share withTurn = share(campaignId, true);
        places.running.lock(campaignId);
        try {
            Duration turnWait = MOMENT;
            Duration placeWait = MOMENT;
            long began = System.nanoTime();
            boolean said = false;
            while (!Thread.currentThread().isInterrupted()) {
                Outcome outcome = placeFirst(places, campaignId, waiting, turnWait, run, isHeavy);
                if (outcome == Outcome.NOT_YET) {
                    outcome = turnFirst(places, campaignId, withTurn, placeWait, run, isHeavy);
                }
                if (outcome != Outcome.NOT_YET) {
                    return outcome == Outcome.DONE;
                }
                if (!said && System.nanoTime() - began >= late.toNanos()) {
                    said = true;
                    log.warn("The fog of war of campaign {} is late: its turn and a thread have not come together for"
                            + " {} s", campaignId, late.toSeconds());
                }
                turnWait = longer(turnWait, LONGER_FOR_THE_TURN, MOST_FOR_THE_TURN);
                placeWait = longer(placeWait, LONGER_WITH_THE_TURN, MOST_WITH_THE_TURN);
            }
        } finally {
            places.running.unlock(campaignId);
        }
        throw new CancellationException("The server stops");
    }

    private static Duration longer(Duration wait, int times, Duration most) {
        Duration next = wait.multipliedBy(times);
        return next.compareTo(most) < 0 ? next : most;
    }

    private Outcome placeFirst(Places places, UUID campaignId, Share share, Duration moment, Run run,
                               boolean isHeavy) {
        SharedPlaces.Place place = places.free.take(share);
        try {
            if (!turnWithin(campaignId, share.payer(), moment)) {
                return Outcome.NOT_YET;
            }
            try {
                return outcome(run, isHeavy);
            } finally {
                turns.unlock(campaignId);
            }
        } finally {
            places.free.giveBack(place);
        }
    }

    /**
     * Whether the campaign's turn came within {@code most}, or a moment when another of the payer's waits longer.
     * The campaigns without an owner are nobody's together for the places, but each waits for its turn on its own.
     */
    boolean turnWithin(UUID campaignId, UUID payer, Duration most) {
        UUID who = payer.equals(NOBODY) ? campaignId : payer;
        if (most.compareTo(MOMENT) <= 0 || !patient.add(who)) {
            return turns.tryLock(campaignId, MOMENT);
        }
        try {
            return turns.tryLock(campaignId, most);
        } finally {
            patient.remove(who);
        }
    }

    private Outcome turnFirst(Places places, UUID campaignId, Share share, Duration most, Run run,
                              boolean isHeavy) {
        turns.lock(campaignId);
        try {
            SharedPlaces.Place place = places.free.takeWithin(share, most);
            if (place == null) {
                return Outcome.NOT_YET;
            }
            try {
                return outcome(run, isHeavy);
            } finally {
                places.free.giveBack(place);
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
        return inPlace(isHeavy ? heavy : background, campaignId, work, () -> null);
    }

    /** As {@link #inBackground}, for a request. */
    <T> T onRequest(UUID campaignId, boolean isHeavy, Supplier<T> work) {
        return inPlace(isHeavy ? heavy : requests, campaignId, work, () -> null);
    }

    /** What came of a calculation with a limit to its time: all there is, or only what it came to when not whole. */
    record Result<T>(T value, boolean whole) {
    }

    /**
     * As {@link #inBackground}, for what may take long without looking it: {@code work} is given how long it may take,
     * and begins again as that of a heavy map, with {@code most}, when {@link #MOST_ORDINARY} was not enough. Several
     * may ask for the same at once: {@code made} gives what another of the campaign has worked out meanwhile, null
     * for nothing yet, and then neither a place is waited for nor anything worked out.
     */
    <T> T inBackground(UUID campaignId, boolean looksHeavy, Duration most, Function<Duration, Result<T>> work,
                       Supplier<@Nullable T> made) {
        return within(background, campaignId, looksHeavy, most, work, made);
    }

    /** As {@link #inBackground(UUID, boolean, Duration, Function, Supplier)}, for a request. */
    <T> T onRequest(UUID campaignId, boolean looksHeavy, Duration most, Function<Duration, Result<T>> work,
                    Supplier<@Nullable T> made) {
        return within(requests, campaignId, looksHeavy, most, work, made);
    }

    /** As {@link #onRequest(UUID, boolean, Duration, Function, Supplier)}, for what nobody else asks for. */
    <T> T onRequest(UUID campaignId, boolean looksHeavy, Duration most, Function<Duration, Result<T>> work) {
        return within(requests, campaignId, looksHeavy, most, work, () -> null);
    }

    /**
     * As {@link #onRequest(UUID, boolean, Duration, Function)}, for a request that has its campaign's turn, for which
     * the campaign's commands wait: so it is not behind what else of the campaign waits for a place, and gives up after
     * waiting for {@link #MOST_WITH_THE_TURN} in all, when it {@code canBeLater}, or else for
     * {@link #MOST_WHEN_NOT_LATER}. Null then.
     */
    <T> @Nullable Result<T> onRequestInTurn(UUID campaignId, boolean looksHeavy, boolean canBeLater, Duration most,
                                            Function<Duration, Result<T>> work) {
        Share share = share(campaignId, true);
        AtomicLong left = new AtomicLong((canBeLater ? MOST_WITH_THE_TURN : MOST_WHEN_NOT_LATER).toNanos());
        if (!looksHeavy) {
            Result<T> result = inPlaceSoon(requests, share, left, () -> work.apply(mostOrdinary));
            if (result == null || result.whole()) {
                return result;
            }
        }
        return inPlaceSoon(heavy, share, left, () -> work.apply(most));
    }

    /** What {@code work} gives, or null when no place came within so many nanoseconds, less those it waited. */
    private static <T> @Nullable T inPlaceSoon(Places places, Share share, AtomicLong left, Supplier<T> work) {
        long asked = System.nanoTime();
        SharedPlaces.Place place = places.free.takeWithin(share, Duration.ofNanos(Math.max(0, left.get())));
        left.addAndGet(asked - System.nanoTime());
        if (place == null) {
            return null;
        }
        try {
            return places.calculate(work);
        } finally {
            places.free.giveBack(place);
        }
    }

    private <T> T within(Places ordinary, UUID campaignId, boolean looksHeavy, Duration most,
                         Function<Duration, Result<T>> work, Supplier<@Nullable T> made) {
        Supplier<@Nullable Result<T>> madeWhole = () -> {
            T there = made.get();
            return there == null ? null : new Result<>(there, true);
        };
        if (!looksHeavy) {
            Result<T> result = inPlace(ordinary, campaignId, () -> work.apply(mostOrdinary), madeWhole);
            if (result.whole()) {
                return result.value();
            }
        }
        return inPlace(heavy, campaignId, () -> work.apply(most), madeWhole).value();
    }

    /**
     * What {@code work} gives, with a place, behind the rest of the campaign; or what {@code made} has once the rest is
     * done.
     */
    private <T> T inPlace(Places places, UUID campaignId, Supplier<T> work, Supplier<@Nullable T> made) {
        // Before the wait: a campaign deleted for good meanwhile still counts for its owner
        Share share = share(campaignId, false);
        places.rest.lock(campaignId);
        try {
            T there = made.get();
            return there != null ? there : inPlace(places, share, work);
        } finally {
            places.rest.unlock(campaignId);
        }
    }

    private <T> T inPlace(Places places, Share share, Supplier<T> work) {
        SharedPlaces.Place place = places.free.take(share);
        try {
            return places.calculate(work);
        } finally {
            places.free.giveBack(place);
        }
    }

    /**
     * A few threads, with a place for each, shared by those whose campaigns they are (see {@link SharedPlaces}). A
     * campaign has one at a time for its {@link Run}s, one for a request that has its turn, and one for the rest (its
     * light, and what other requests ask for), and one of each that waits. Those that may have the turn while they wait
     * are not behind the rest.
     */
    private static final class Places {

        private final Executor threads;
        private final SharedPlaces<Share> free;
        /** The campaigns with a {@link Run} under way here. Waited for with neither a place nor the turn. */
        private final CampaignOrder running = new CampaignOrder();
        /** The campaigns with something else worked out here, or waiting for a place for it. */
        private final CampaignOrder rest = new CampaignOrder();

        private Places(Executor threads, int atOnce) {
            this.threads = threads;
            this.free = new SharedPlaces<>(atOnce);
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
