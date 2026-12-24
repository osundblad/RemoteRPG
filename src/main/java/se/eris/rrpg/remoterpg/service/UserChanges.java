package se.eris.rrpg.remoterpg.service;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.concurrent.atomic.AtomicReference;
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
 * <p>It has no collaborators, as Hibernate asks for it while the entity manager factory is being built.
 */
@Slf4j
@Component
public class UserChanges {

    /**
     * What is kept, and how many transactions are changing users now. A new one for every change of either, so that
     * rows read meanwhile are told to be out of date by this no longer being the one they were read under.
     */
    private record State(@Nullable UserRows rows, int writers) {
    }

    private final AtomicReference<State> state = new AtomicReference<>(new State(null, 0));
    /** What reads the users again once a change has ended, set by {@link UserDirectory}; none before. */
    private volatile Runnable afterChange = () -> { };

    /**
     * A user or a way to sign in is about to be written in the transaction under way: nothing kept is used until
     * that transaction has ended. Refused without a transaction, whose end could not be told.
     */
    public void changing() {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            throw new IllegalStateException("A user is changed only in a transaction");
        }
        state.updateAndGet(now -> new State(null, now.writers() + 1));
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCompletion(int status) {
                ended();
            }
        });
    }

    private void ended() {
        State now = state.updateAndGet(before -> new State(null, before.writers() - 1));
        if (now.writers() == 0) {
            try {
                afterChange.run();
            } catch (RuntimeException e) {
                // Whoever asks next reads them
                log.debug("The users were not read again after a change: {}", e.getMessage());
            }
        }
    }

    /** What is to read the users again once a change of them has ended (it may fail: they are read when asked for). */
    void afterChange(Runnable read) {
        this.afterChange = read;
    }

    /**
     * The users as kept; when none are kept, as {@code read} reads them now, kept from then on unless a change began
     * or ended meanwhile. Null while a change is under way, or when {@code read} gives none: the database is to be
     * asked.
     */
    @Nullable UserRows rows(Supplier<@Nullable UserRows> read) {
        State before = state.get();
        if (before.writers() > 0) {
            return null;
        }
        if (before.rows() != null) {
            return before.rows();
        }
        UserRows rows = read.get();
        if (rows == null) {
            return null;
        }
        // Read after the state was looked at: whatever was committed before is in them, and a change that began
        // since has replaced the state, so they are used for this answer only.
        state.compareAndSet(before, new State(rows, 0));
        return rows;
    }

    /** Whether users are kept and no change is under way, for tests. */
    boolean kept() {
        State now = state.get();
        return now.writers() == 0 && now.rows() != null;
    }
}
