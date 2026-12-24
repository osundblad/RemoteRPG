package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * What is kept read of the users is used only while no transaction is changing a user, and let go when one has ended,
 * however it went: an answer from it is the answer the database would give.
 */
class UserChangesTests {

    private final UserChanges changes = new UserChanges();
    private final AtomicInteger reads = new AtomicInteger();

    private UserRows read() {
        reads.incrementAndGet();
        return UserRows.of(List.of(), List.of());
    }

    /** Ends the transaction under way, as it went. */
    private static void end(int status) {
        List<TransactionSynchronization> ending = TransactionSynchronizationManager.getSynchronizations();
        TransactionSynchronizationManager.clearSynchronization();
        ending.forEach(synchronization -> synchronization.afterCompletion(status));
    }

    @AfterEach
    void noTransaction() {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }

    @Test
    void theUsersAreReadOnce_andKept() {
        UserRows first = changes.rows(this::read);

        assertThat(changes.rows(this::read)).isSameAs(first);
        assertThat(changes.kept()).isTrue();
        assertThat(reads).hasValue(1);
    }

    @Test
    void whileAUserIsBeingChangedNothingIsKeptOrRead() {
        changes.rows(this::read);
        TransactionSynchronizationManager.initSynchronization();

        changes.changing();

        assertThat(changes.rows(this::read)).as("the database is to be asked").isNull();
        assertThat(changes.kept()).isFalse();
        assertThat(reads).hasValue(1);
    }

    @ParameterizedTest
    @ValueSource(ints = {TransactionSynchronization.STATUS_COMMITTED, TransactionSynchronization.STATUS_ROLLED_BACK,
            TransactionSynchronization.STATUS_UNKNOWN})
    void whenTheChangeHasEnded_howeverItWent_theUsersAreReadAgain(int status) {
        UserRows before = changes.rows(this::read);
        TransactionSynchronizationManager.initSynchronization();
        changes.changing();

        end(status);

        assertThat(changes.kept()).isFalse();
        assertThat(changes.rows(this::read)).isNotNull().isNotSameAs(before);
        assertThat(reads).hasValue(2);
    }

    @Test
    void whatReadsTheUsersAgainIsRunOnceTheLastChangeHasEnded_andMayFail() {
        AtomicInteger again = new AtomicInteger();
        changes.afterChange(() -> {
            again.incrementAndGet();
            throw new IllegalStateException("The database is away");
        });
        TransactionSynchronizationManager.initSynchronization();
        changes.changing();
        changes.changing(); // two users in one transaction
        List<TransactionSynchronization> both = TransactionSynchronizationManager.getSynchronizations();
        TransactionSynchronizationManager.clearSynchronization();

        both.getFirst().afterCompletion(TransactionSynchronization.STATUS_COMMITTED);
        assertThat(again).as("the other is still under way").hasValue(0);
        assertThat(changes.rows(this::read)).isNull();
        both.getLast().afterCompletion(TransactionSynchronization.STATUS_COMMITTED);

        assertThat(again).hasValue(1);
        assertThat(changes.rows(this::read)).isNotNull();
    }

    /** They may have been read before the change committed: used for the one answer, never kept. */
    @Test
    void usersReadWhileAChangeBeganAreNotKept() {
        TransactionSynchronizationManager.initSynchronization();

        UserRows raced = changes.rows(() -> {
            changes.changing(); // begins while the users are being read
            return read();
        });

        assertThat(raced).isNotNull();
        assertThat(changes.kept()).isFalse();
        end(TransactionSynchronization.STATUS_COMMITTED);
        assertThat(changes.rows(this::read)).isNotSameAs(raced);
        assertThat(reads).hasValue(2);
    }

    /** As after a change that ended while they were read: the state is no longer the one they were read under. */
    @Test
    void usersReadWhileAChangeBeganAndEndedAreNotKeptEither() {
        TransactionSynchronizationManager.initSynchronization();

        UserRows raced = changes.rows(() -> {
            changes.changing();
            end(TransactionSynchronization.STATUS_COMMITTED);
            return read();
        });

        assertThat(raced).isNotNull();
        assertThat(changes.kept()).isFalse();
    }

    @Test
    void whenTheUsersCannotBeReadNowNothingIsKept() {
        assertThat(changes.rows(() -> null)).isNull();

        assertThat(changes.kept()).isFalse();
        assertThat(changes.rows(this::read)).isNotNull();
    }

    /** Its end could not be told, so what is kept could not be let go in time. */
    @Test
    void aChangeOutsideATransactionIsRefused() {
        assertThatThrownBy(changes::changing).isInstanceOf(IllegalStateException.class)
                .hasMessage("A user is changed only in a transaction");
        assertThat(changes.rows(this::read)).as("nothing is under way").isNotNull();
    }
}
