package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Supplier;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * What is kept read of the users is used only while no transaction is changing a user, and let go when one has ended,
 * however it went: an answer from it is the answer the database would give.
 */
@ExtendWith(OutputCaptureExtension.class)
class UserChangesTests {

    private final AtomicLong now = new AtomicLong(Long.MAX_VALUE - 5); // as nanoTime may, it runs over
    private final UserChanges changes = new UserChanges(now::get);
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

    @Test
    void whenTheChangeIsCommittedTheUsersAreReadAgain() {
        UserRows before = changes.rows(this::read);
        TransactionSynchronizationManager.initSynchronization();
        changes.changing();

        end(TransactionSynchronization.STATUS_COMMITTED);

        assertThat(changes.kept()).isFalse();
        assertThat(changes.rows(this::read)).isNotNull().isNotSameAs(before);
        assertThat(reads).hasValue(2);
    }

    /** The database may commit it all the same, a little later. */
    @ParameterizedTest
    @ValueSource(ints = {TransactionSynchronization.STATUS_ROLLED_BACK, TransactionSynchronization.STATUS_UNKNOWN})
    void afterAChangeThatDidNotEndCommittedTheDatabaseIsAskedForAWhile(int status) {
        UserRows before = changes.rows(this::read);
        TransactionSynchronizationManager.initSynchronization();
        changes.changing();
        end(status);
        assertThat(changes.rows(this::read)).isNull();

        now.addAndGet(UserChanges.UNSURE.toNanos() - 1);
        TransactionSynchronizationManager.initSynchronization();
        changes.changing(); // another user's, which says nothing of the first
        end(TransactionSynchronization.STATUS_COMMITTED);
        assertThat(changes.rows(this::read)).isNull();
        assertThat(reads).hasValue(1);

        now.incrementAndGet();
        assertThat(changes.rows(this::read)).isNotNull().isNotSameAs(before);
        assertThat(changes.kept()).isTrue();
    }

    @Test
    void usersThatCannotBeReadAreAskedOfTheDatabase_andReadAgainAfterAWhile(CapturedOutput output) {
        Supplier<UserRows> failing = () -> {
            reads.incrementAndGet();
            throw new IllegalArgumentException("secret@example.com");
        };

        assertThat(changes.rows(failing)).isNull();
        assertThat(changes.rows(failing)).isNull();
        assertThat(reads).as("not tried by every question").hasValue(1);
        now.addAndGet(UserChanges.UNREAD.toNanos());
        assertThat(changes.rows(failing)).isNull();

        assertThat(output.getAll().lines().filter(line -> line.contains("The users could not be read")))
                .singleElement().asString().contains("IllegalArgumentException");
        assertThat(output.getAll()).doesNotContain("secret@example.com");
        now.addAndGet(UserChanges.UNREAD.toNanos());
        assertThat(changes.rows(this::read)).isNotNull();
        assertThat(changes.kept()).isTrue();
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
