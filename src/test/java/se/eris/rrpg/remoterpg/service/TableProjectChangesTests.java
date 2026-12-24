package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** A change to a tables project counts once it has committed: at once without a transaction, never when rolled back. */
class TableProjectChangesTests {

    private final TableProjectChanges changes = new TableProjectChanges();
    private final UUID project = UUID.randomUUID();

    @AfterEach
    void noTransaction() {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }

    @Test
    void withoutATransactionAChangeCountsAtOnce_forItsProjectOnly() {
        assertThat(changes.of(project)).isZero();

        changes.changed(project);
        changes.changed(project);

        assertThat(changes.of(project)).isEqualTo(2);
        assertThat(changes.of(UUID.randomUUID())).isZero();
    }

    @Test
    void inATransactionAChangeCountsOnceItHasCommitted() {
        TransactionSynchronizationManager.initSynchronization();

        changes.changed(project);
        assertThat(changes.of(project)).as("not committed yet").isZero();
        TransactionSynchronizationManager.getSynchronizations().forEach(TransactionSynchronization::afterCommit);

        assertThat(changes.of(project)).isEqualTo(1);
    }

    @Test
    void aChangeThatIsRolledBackNeverCounts() {
        TransactionSynchronizationManager.initSynchronization();

        changes.changed(project);
        TransactionSynchronizationManager.getSynchronizations()
                .forEach(s -> s.afterCompletion(TransactionSynchronization.STATUS_ROLLED_BACK));

        assertThat(changes.of(project)).isZero();
    }
}
