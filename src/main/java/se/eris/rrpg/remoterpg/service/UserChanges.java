package se.eris.rrpg.remoterpg.service;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.Duration;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.LongSupplier;
import java.util.function.Supplier;

/**
 * Whether what the server keeps read of the users ({@link UserRows}) is what the database holds. Every change to a
 * user or a way to sign in is told here before its statement is sent ({@link #changing}, by
 * {@code UserChangeListener}, which Hibernate calls for each such entity it is about to insert, update or delete),
 * and from then until its transaction has ended nothing kept is used: whoever asks reads the database, as before
 * there was anything kept. When the transaction has ended, however it went, what was kept is let go, and read again.
 * So an answer from what is kept is the answer the database would give at that moment, and blocking a user acts on
 * the request it acted on before.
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

    /** How long the database is asked after a change that did not end committed, as far as the server knows. */
    static final Duration UNSURE = Duration.ofSeconds(60);
    /** How long the database is asked after the users could not be read, before they are read again. */
    static final Duration UNREAD = Duration.ofSeconds(10);

    /**
     * What is kept, how many transactions are changing users now, and until when (by the clock) the database is asked
     * in any case. A new one for every change of any, so that rows read meanwhile are told to be out of date by this
     * no longer being the one they were read under.
     */
    private record State(@Nullable UserRows rows, int writers, long askUntil) {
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
        this.state = new AtomicReference<>(new State(null, 0, clock.getAsLong()));
    }

    /**
     * A user or a way to sign in is about to be written in the transaction under way: nothing kept is used until
     * that transaction has ended. Refused without a transaction, whose end could not be told.
     */
    public void changing() {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            throw new IllegalStateException("A user is changed only in a transaction");
        }
        state.updateAndGet(now -> new State(null, now.writers() + 1, now.askUntil()));
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCompletion(int status) {
                ended(status == STATUS_COMMITTED);
            }
        });
    }

    private void ended(boolean committed) {
        State now = state.updateAndGet(before -> new State(null, before.writers() - 1,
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
     * The users as kept; when none are kept, as {@code read} reads them now, kept from then on unless a change began
     * or ended meanwhile. Null when the database is to be asked: while a change is under way, for a while after one
     * that did not end committed, when {@code read} gives none, and for a while after it failed.
     */
    @Nullable UserRows rows(Supplier<@Nullable UserRows> read) {
        State before = state.get();
        if (before.writers() > 0 || before.askUntil() - clock.getAsLong() > 0) {
            return null;
        }
        if (before.rows() != null) {
            return before.rows();
        }
        UserRows rows;
        try {
            rows = read.get();
        } catch (RuntimeException e) {
            unread(before, e);
            return null;
        }
        if (rows == null) {
            return null;
        }
        unread = false;
        // Read after the state was looked at: whatever was committed before is in them, and a change that began
        // since has replaced the state, so they are used for this answer only.
        state.compareAndSet(before, new State(rows, 0, before.askUntil()));
        return rows;
    }

    /** The users could not be read, all of them at once: whoever asks reads the one they ask for, as they need it. */
    private void unread(State before, RuntimeException e) {
        state.compareAndSet(before, new State(null, 0, clock.getAsLong() + UNREAD.toNanos()));
        if (!unread) {
            unread = true;
            // What went wrong may quote a user's row, so only its kind is told
            log.warn("The users could not be read to be kept in memory, and are asked of the database: {}",
                    e.getClass().getName());
        }
    }

    /** Forgets that the database is to be asked for a while, for tests. */
    void sure() {
        state.updateAndGet(now -> new State(now.rows(), now.writers(), clock.getAsLong()));
    }

    /** Whether users are kept and no change is under way, for tests. */
    boolean kept() {
        State now = state.get();
        return now.writers() == 0 && now.rows() != null;
    }
}
