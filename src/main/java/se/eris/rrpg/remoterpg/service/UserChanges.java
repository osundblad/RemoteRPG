package se.eris.rrpg.remoterpg.service;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.Duration;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.LongSupplier;
import java.util.function.UnaryOperator;

/**
 * Whether what the server keeps read of the users ({@link UserRows}) is what the database holds. Every change to a
 * user or a way to sign in is told here before its statement is sent ({@link #changing}, {@link #changingWay}, by
 * {@code UserChangeListener}, which Hibernate calls for each such entity it is about to insert, update or delete),
 * and from then until its transaction has ended nothing kept is used: whoever asks reads the database, as before
 * there was anything kept. When no such transaction is under way any more, the users that were changed since are read
 * again, all in one transaction, and until they have been the database is asked for the others too. So an answer from
 * what is kept is the answer the database would give at that moment, and blocking a user acts on the request it acted
 * on before.
 *
 * <p>Two things have the database asked for a while before the users are kept again: a transaction that did not end
 * committed as far as the server knows ({@link #UNSURE}), as the database may yet commit it, when the connection was
 * lost at that moment, say; and users that could not be read ({@link #UNREAD}).
 *
 * <p>It has no collaborators, as Hibernate asks for it while the entity manager factory is being built.
 */
@Slf4j
@Component
public class UserChanges {

    /** Reads users again. */
    interface Reading {

        /**
         * What is to be kept from now on: {@code kept} with the users with the ids in {@code changed} as the database
         * holds them now, or every user when nothing is kept. Null when they cannot be read just now.
         */
        @Nullable UserRows read(@Nullable UserRows kept, Set<UUID> changed);
    }

    /** How long the database is asked after a change that did not end committed, as far as the server knows. */
    static final Duration UNSURE = Duration.ofSeconds(60);
    /** How long the database is asked after the users could not be read, before they are read again. */
    static final Duration UNREAD = Duration.ofSeconds(10);
    /** How many users are read again by their ids at most; when more were changed, all are read. */
    static final int MOST_CHANGED = 100;

    /**
     * What is kept, the users changed since it was read (none when nothing is kept), how many transactions are
     * changing users now, and until when (by the clock) the database is asked in any case. A new one for every change
     * of any, so that rows read meanwhile are told to be out of date by this no longer being the one they were read
     * under.
     */
    private record State(@Nullable UserRows rows, Set<UUID> changed, int writers, long askUntil) {

        /** With one more transaction that changes these users. */
        State changing(Set<UUID> users) {
            Set<UUID> all = new HashSet<>(changed);
            all.addAll(users);
            return rows == null || all.size() > MOST_CHANGED ? changingAny()
                    : new State(rows, all, writers + 1, askUntil);
        }

        /** With one more transaction, which may change any user: nothing is kept. */
        State changingAny() {
            return new State(null, Set.of(), writers + 1, askUntil);
        }

        boolean current() {
            return writers == 0 && rows != null && changed.isEmpty();
        }
    }

    /** Nanoseconds from some moment, as {@link System#nanoTime}. */
    private final LongSupplier clock;
    private final AtomicReference<State> state;
    /** Whether the users could not be read the last time, which is logged once. */
    private volatile boolean unread;
    /** What reads the users again once a change has ended, set by {@link UserDirectory}; none before. */
    private volatile Runnable afterChange = () -> { };

    public UserChanges() {
        this(System::nanoTime);
    }

    UserChanges(LongSupplier clock) {
        this.clock = clock;
        this.state = new AtomicReference<>(new State(null, Set.of(), 0, clock.getAsLong()));
    }

    /**
     * The user with the id is about to be written in the transaction under way: nothing kept is used until that
     * transaction has ended and the user was read again. Refused without a transaction, whose end could not be told.
     */
    public void changing(UUID userId) {
        begin(now -> now.changing(Set.of(userId)));
    }

    /**
     * A way to sign in is about to be written in the transaction under way, as {@link #changing(UUID)}: it is of the
     * user with this id now, and may have been another's, as what is kept knows.
     */
    public void changingWay(UUID wayId, UUID userId) {
        begin(now -> {
            Set<UUID> theirs = new HashSet<>(Set.of(userId));
            UUID before = now.rows() == null ? null : now.rows().ownerOf(wayId);
            if (before != null) {
                theirs.add(before);
            }
            return now.changing(theirs);
        });
    }

    /** As {@link #changing(UUID)}, for a change that may be of any user: all are read again. */
    public void changing() {
        begin(State::changingAny);
    }

    private void begin(UnaryOperator<State> change) {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            throw new IllegalStateException("A user is changed only in a transaction");
        }
        state.updateAndGet(change);
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCompletion(int status) {
                ended(status == STATUS_COMMITTED);
            }
        });
    }

    private void ended(boolean committed) {
        State now = state.updateAndGet(before -> new State(before.rows(), before.changed(), before.writers() - 1,
                committed ? before.askUntil() : later(before.askUntil(), clock.getAsLong() + UNSURE.toNanos())));
        if (now.writers() == 0) {
            try {
                afterChange.run();
            } catch (RuntimeException e) {
                // Whoever asks next has them read
                log.debug("The users were not read again after a change: {}", e.getMessage());
            }
        }
    }

    private static long later(long one, long other) {
        return one - other > 0 ? one : other;
    }

    /** What is to read the users again once a change of them has ended (it may fail: they are read when asked for). */
    void afterChange(Runnable read) {
        this.afterChange = read;
    }

    /**
     * The users as kept; when some were changed since, or none are kept, as {@code reading} reads them now, kept from
     * then on. Null when the database is to be asked: while a change is under way, for a while after one that did not
     * end committed, when one began while the users were read, when {@code reading} gives none, and for a while after
     * it failed.
     */
    @Nullable UserRows rows(Reading reading) {
        State before = state.get();
        if (before.writers() > 0 || before.askUntil() - clock.getAsLong() > 0) {
            return null;
        }
        if (before.current()) {
            return before.rows();
        }
        UserRows rows;
        try {
            rows = reading.read(before.rows(), before.changed());
        } catch (RuntimeException e) {
            unread(before, e);
            return null;
        }
        if (rows == null) {
            return null;
        }
        unread = false;
        // Read after the state was looked at: whatever was committed before is in them. A change that began since has
        // replaced the state, and they may then be of two moments, before it and after: they are not used at all.
        return state.compareAndSet(before, new State(rows, Set.of(), 0, before.askUntil())) ? rows : null;
    }

    /** The users could not be read, all of them at once: whoever asks reads the one they ask for, as they need it. */
    private void unread(State before, RuntimeException e) {
        state.compareAndSet(before, new State(before.rows(), before.changed(), 0,
                clock.getAsLong() + UNREAD.toNanos()));
        if (!unread) {
            unread = true;
            // What went wrong may quote a user's row, so only its kind is told
            log.warn("The users could not be read to be kept in memory, and are asked of the database: {}",
                    e.getClass().getName());
        }
    }

    /** Forgets that the database is to be asked for a while, for tests. */
    void sure() {
        state.updateAndGet(now -> new State(now.rows(), now.changed(), now.writers(), clock.getAsLong()));
    }

    /** The users as kept while they are what the database holds, else null; for tests. */
    @Nullable UserRows kept() {
        State now = state.get();
        return now.current() ? now.rows() : null;
    }
}
