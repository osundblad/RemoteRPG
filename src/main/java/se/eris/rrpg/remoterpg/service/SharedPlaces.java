package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;

import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.locks.Condition;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.LongSupplier;

/**
 * A few places that many want, shared by how long each has had one: the next free place goes to whoever has had places
 * for the shortest time, and among those that are alike to the one that asked first. In the order they were asked for,
 * somebody with sixteen campaigns would have sixteen turns to everybody else's one; here somebody who wants a place now
 * and then gets the next one, however many others want them all the time.
 * <p>
 * Everybody has an account of the time they have had places. Who asks, waiting for none already, does not get the time
 * back that they left to others: their account is brought up to that of the one who last got a place, if it was less.
 * Having a place meanwhile changes nothing in that, or who always kept one could save up time to have every place for
 * long. While somebody waits no other gets a place whose account is above theirs, so nobody falls behind by waiting,
 * and nobody waits without an end: the others' accounts grow past theirs.
 *
 * Nobody has more than so many places at once, if that is given: then a place may stay free while they wait. Some of
 * what the places are for may be bounded more, in all and for each ({@link Bounds}): whoever has to wait for such a
 * place has none meanwhile, and those behind them get theirs. When somebody waits for places of both kinds, one of
 * those bounded more comes first, unless another of theirs has waited long ({@link #LONGEST_BEHIND}).
 *
 * @param <W> who the time is counted for
 */
final class SharedPlaces<W> {

    /**
     * How long a place may have waited that one bounded more, of the same account, still goes before: less than whoever
     * has a campaign's turn waits for one at most.
     */
    static final Duration LONGEST_BEHIND = Duration.ofMillis(500);

    /** Somebody's place, or their wait for one. */
    static final class Place {

        private final Account account;
        private final Condition given;
        /** Whether it is one of those bounded more. */
        private final boolean isBounded;
        /** When it was asked for, by the {@link #clock}. */
        private final long asked;
        /** When it was given, by the {@link #clock}; of no meaning before. */
        private long since;
        private boolean isGiven;

        private Place(Account account, Condition given, boolean isBounded, long asked) {
            this.asked = asked;
            this.isBounded = isBounded;
            this.account = account;
            this.given = given;
        }
    }

    /** What somebody has had: the time of the places given back, and those they have now. */
    private static final class Account {

        private long had;
        private final List<Place> has = new ArrayList<>();
        private int waiting;

        /** How long they have had places, those they have now too. */
        private long at(long now) {
            long sum = had;
            for (Place place : has) {
                sum += now - place.since;
            }
            return sum;
        }

        private boolean isIdle() {
            return waiting == 0 && has.isEmpty();
        }
    }

    /**
     * How many places one may have at once; and of the places bounded more, how many may be taken at once, and how many
     * by one.
     */
    record Bounds(int each, int bounded, int boundedEach) {
    }

    private final LongSupplier clock;
    private final Bounds most;
    /** How many of the places bounded more are taken. */
    private int bounded;
    private final ReentrantLock lock = new ReentrantLock();
    private final Map<W, Account> accounts = new HashMap<>();
    /** Those who wait, in the order they came. */
    private final List<Place> line = new ArrayList<>();
    private int free;
    /** The account of the one who last got a place, as it was then; it never goes back while anybody wants a place. */
    private long level;

    SharedPlaces(int places) {
        this(places, places);
    }

    /** {@code mostEach}: how many of the places one may have at once. */
    SharedPlaces(int places, int mostEach) {
        this(places, new Bounds(mostEach, places, mostEach));
    }

    SharedPlaces(int places, Bounds most) {
        this(places, most, System::nanoTime);
    }

    /** {@code clock}: what tells the time, in nanoseconds. */
    SharedPlaces(int places, LongSupplier clock) {
        this(places, new Bounds(places, places, places), clock);
    }

    SharedPlaces(int places, Bounds most, LongSupplier clock) {
        this.free = places;
        this.most = most;
        this.clock = clock;
    }

    /** Waits for a place, for as long as it takes, to be given back with {@link #giveBack}. */
    Place take(W who) {
        lock.lock();
        try {
            Place place = ask(who, false);
            while (!place.isGiven) {
                place.given.awaitUninterruptibly();
            }
            return place;
        } finally {
            lock.unlock();
        }
    }

    /**
     * As {@link #take}; null when none came within {@code most}, or when the thread is interrupted, before it asks or
     * while it waits, as it is then still.
     */
    @Nullable Place takeWithin(W who, Duration most) {
        return takeWithin(who, most, false);
    }

    /** {@code isBounded}: one of those bounded more. */
    @Nullable Place takeWithin(W who, Duration most, boolean isBounded) {
        if (Thread.currentThread().isInterrupted()) {
            return null;
        }
        lock.lock();
        try {
            Place place = ask(who, isBounded);
            long left = most.toNanos();
            try {
                while (!place.isGiven && left > 0) {
                    left = place.given.awaitNanos(left);
                }
            } catch (InterruptedException _) {
                Thread.currentThread().interrupt();
            }
            if (place.isGiven) {
                return place;
            }
            line.remove(place);
            place.account.waiting--;
            forgetIdle();
            return null;
        } finally {
            lock.unlock();
        }
    }

    void giveBack(Place place) {
        lock.lock();
        try {
            place.account.had += clock.getAsLong() - place.since;
            place.account.has.remove(place);
            bounded -= place.isBounded ? 1 : 0;
            free++;
            give();
            forgetIdle();
        } finally {
            lock.unlock();
        }
    }

    /** How many wait for a place. */
    int waiting() {
        lock.lock();
        try {
            return line.size();
        } finally {
            lock.unlock();
        }
    }

    private Place ask(W who, boolean isBounded) {
        Account account = accounts.computeIfAbsent(who, _ -> new Account());
        if (account.waiting == 0) {
            account.had += Math.max(0, level - account.at(clock.getAsLong()));
        }
        Place place = new Place(account, lock.newCondition(), isBounded, clock.getAsLong());
        account.waiting++;
        line.add(place);
        give();
        return place;
    }

    /** Whether the bounds leave room for the place. */
    private boolean mayHave(Place place) {
        List<Place> has = place.account.has;
        return has.size() < most.each() && (!place.isBounded || bounded < most.bounded()
                && has.stream().filter(taken -> taken.isBounded).count() < most.boundedEach());
    }

    /** Gives the free places to those who are to have them. */
    private void give() {
        while (free > 0 && !line.isEmpty()) {
            long now = clock.getAsLong();
            Place next = null;
            long least = 0;
            for (Place place : line) {
                if (!mayHave(place)) {
                    continue;
                }
                long had = place.account.at(now);
                // Of their own, a place bounded more goes first, but not for long: they may get one place at a time
                boolean ownFirst = next != null && next.account == place.account && place.isBounded && !next.isBounded
                        && now - next.asked < LONGEST_BEHIND.toNanos();
                if (next == null || had < least || ownFirst) {
                    next = place;
                    least = had;
                }
            }
            if (next == null) {
                return;
            }
            line.remove(next);
            free--;
            level = Math.max(level, least);
            next.account.waiting--;
            next.account.has.add(next);
            bounded += next.isBounded ? 1 : 0;
            next.since = now;
            next.isGiven = true;
            next.given.signal();
        }
    }

    /** Forgets the accounts that say no more than a new one would. */
    private void forgetIdle() {
        accounts.values().removeIf(account -> account.isIdle() && account.had <= level);
        if (accounts.values().stream().allMatch(Account::isIdle)) {
            accounts.clear(); // nobody wants a place: there is nobody to be behind
            level = 0;
        }
    }

    /** How many accounts are kept. */
    int accounts() {
        lock.lock();
        try {
            return accounts.size();
        } finally {
            lock.unlock();
        }
    }
}
