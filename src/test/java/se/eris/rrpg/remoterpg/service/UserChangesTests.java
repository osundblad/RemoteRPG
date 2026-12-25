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
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserIdentity;

import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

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

    /** Whom the last read was of: null for all users. */
    private Set<UUID> readAgain;

    private UserRows read(UserRows kept, Set<UUID> changed) {
        reads.incrementAndGet();
        readAgain = kept == null ? null : changed;
        return UserRows.of(List.of(), List.of());
    }

    /** One transaction with this change, from its beginning to its end. */
    private void ended(int status, Runnable change) {
        TransactionSynchronizationManager.initSynchronization();
        change.run();
        end(status);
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
        assertThat(changes.kept()).isNotNull();
        assertThat(reads).hasValue(1);
    }

    @Test
    void whileAUserIsBeingChangedNothingIsKeptOrRead() {
        changes.rows(this::read);
        TransactionSynchronizationManager.initSynchronization();

        changes.changing();

        assertThat(changes.rows(this::read)).as("the database is to be asked").isNull();
        assertThat(changes.kept()).isNull();
        assertThat(reads).hasValue(1);
    }

    @Test
    void whenTheChangeIsCommittedTheUsersAreReadAgain() {
        UserRows before = changes.rows(this::read);
        TransactionSynchronizationManager.initSynchronization();
        changes.changing();

        end(TransactionSynchronization.STATUS_COMMITTED);

        assertThat(changes.kept()).isNull();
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
        assertThat(changes.kept()).isNotNull();
    }

    @Test
    void usersThatCannotBeReadAreAskedOfTheDatabase_andReadAgainAfterAWhile(CapturedOutput output) {
        UserChanges.Reading failing = (_, _) -> {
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
        assertThat(changes.kept()).isNotNull();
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

    /** They may be of two moments, before the change and after: the database is asked. */
    @Test
    void usersReadWhileAChangeBeganAreNotUsed() {
        TransactionSynchronizationManager.initSynchronization();

        UserRows raced = changes.rows((kept, changed) -> {
            changes.changing(); // begins while the users are being read
            return read(kept, changed);
        });

        assertThat(raced).isNull();
        assertThat(changes.kept()).isNull();
        end(TransactionSynchronization.STATUS_COMMITTED);
        assertThat(changes.rows(this::read)).isNotNull();
        assertThat(reads).hasValue(2);
    }

    /** As after a change that ended while they were read: the state is no longer the one they were read under. */
    @Test
    void usersReadWhileAChangeBeganAndEndedAreNotUsedEither() {
        TransactionSynchronizationManager.initSynchronization();

        UserRows raced = changes.rows((kept, changed) -> {
            changes.changing();
            end(TransactionSynchronization.STATUS_COMMITTED);
            return read(kept, changed);
        });

        assertThat(raced).isNull();
        assertThat(changes.kept()).isNull();
    }

    @Test
    void onlyTheUsersChangedSinceAreReadAgain_ofAllTheChangesThatOverlapped() {
        UUID one = UUID.randomUUID();
        UUID other = UUID.randomUUID();
        changes.rows(this::read);
        assertThat(readAgain).as("all at first").isNull();

        TransactionSynchronizationManager.initSynchronization();
        changes.changing(one);
        List<TransactionSynchronization> first = TransactionSynchronizationManager.getSynchronizations();
        TransactionSynchronizationManager.clearSynchronization();
        ended(TransactionSynchronization.STATUS_COMMITTED, () -> changes.changing(other));
        assertThat(changes.rows(this::read)).as("one is still being changed").isNull();
        first.getFirst().afterCompletion(TransactionSynchronization.STATUS_COMMITTED);

        assertThat(changes.kept()).as("before they are read").isNull();
        assertThat(changes.rows(this::read)).isNotNull();
        assertThat(readAgain).containsExactlyInAnyOrder(one, other);
        ended(TransactionSynchronization.STATUS_COMMITTED, () -> changes.changing(one));
        changes.rows(this::read);
        assertThat(readAgain).as("the other was read").containsExactly(one);
    }

    /** Whether the database made the change is known a minute later, or the read failed: they are still to be read. */
    @Test
    void theUsersOfAChangeWhoseEndIsNotKnown_orThatCouldNotBeRead_areReadLater() {
        UUID unsure = UUID.randomUUID();
        UUID other = UUID.randomUUID();
        changes.rows(this::read);

        ended(TransactionSynchronization.STATUS_UNKNOWN, () -> changes.changing(unsure));
        ended(TransactionSynchronization.STATUS_COMMITTED, () -> changes.changing(other));
        now.addAndGet(UserChanges.UNSURE.toNanos());
        assertThat(changes.rows((_, _) -> {
            throw new IllegalStateException("The database is away");
        })).isNull();
        now.addAndGet(UserChanges.UNREAD.toNanos());

        assertThat(changes.rows(this::read)).isNotNull();
        assertThat(readAgain).containsExactlyInAnyOrder(unsure, other);
    }

    @Test
    void aWayToSignInIsAlsoOfTheUserItIsKeptAsBefore() {
        UUID before = UUID.randomUUID();
        UUID after = UUID.randomUUID();
        UserIdentity way = new UserIdentity(before, SignInProvider.TELEGRAM, "42");
        changes.rows((_, _) -> UserRows.of(List.of(), List.of(way)));

        ended(TransactionSynchronization.STATUS_COMMITTED, () -> changes.changingWay(way.getId(), after));

        changes.rows(this::read);
        assertThat(readAgain).containsExactlyInAnyOrder(before, after);
    }

    @Test
    void allUsersAreReadWhenManyChanged_orItIsNotKnownWho() {
        changes.rows(this::read);
        ended(TransactionSynchronization.STATUS_COMMITTED, () -> {
            for (int i = 0; i < UserChanges.MOST_CHANGED; i++) {
                changes.changing(UUID.randomUUID());
            }
        });
        changes.rows(this::read);
        assertThat(readAgain).hasSize(UserChanges.MOST_CHANGED);

        ended(TransactionSynchronization.STATUS_COMMITTED, () -> {
            for (int i = 0; i <= UserChanges.MOST_CHANGED; i++) {
                changes.changing(UUID.randomUUID());
            }
        });
        changes.rows(this::read);
        assertThat(readAgain).isNull();

        ended(TransactionSynchronization.STATUS_COMMITTED, () -> {
            changes.changing(UUID.randomUUID());
            changes.changing();
            changes.changing(UUID.randomUUID());
        });
        changes.rows(this::read);
        assertThat(readAgain).isNull();
    }

    @Test
    void whenTheUsersCannotBeReadNowNothingIsKept() {
        assertThat(changes.rows((_, _) -> null)).isNull();

        assertThat(changes.kept()).isNull();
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
