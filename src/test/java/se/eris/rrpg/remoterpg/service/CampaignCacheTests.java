package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

/**
 * How the board caches keep a campaign: read once, forgotten when a change commits and before other work after the
 * commit, never holding what is not committed.
 */
class CampaignCacheTests {

    private final UUID campaign = UUID.randomUUID();
    private final UUID other = UUID.randomUUID();
    private final Set<UUID> existing = Set.of(campaign, other);
    private final AtomicInteger reads = new AtomicInteger();
    /** Run while a campaign is read, as a change committing meanwhile. */
    private Runnable whileReading = () -> {
    };
    private final CampaignCache<String> cache = new CampaignCache<>(mock(PlatformTransactionManager.class), id -> {
        if (!existing.contains(id)) {
            return null;
        }
        whileReading.run();
        return "read " + reads.incrementAndGet();
    }, "nothing");

    @Test
    void aCampaignIsReadOnce() {
        assertThat(cache.get(campaign)).isEqualTo("read 1");
        assertThat(cache.get(campaign)).isEqualTo("read 1");
        assertThat(cache.committed(campaign)).isEqualTo("read 1");
        assertThat(cache.loads()).isOne();
    }

    @Test
    void aChangeForgetsTheCampaignOnceItCommits_butNotWhenItRollsBack() {
        cache.get(campaign);
        cache.get(other);

        inTransaction(() -> cache.changed(campaign), true);
        assertThat(cache.kept()).isOne(); // the other campaign is kept
        assertThat(cache.get(campaign)).isEqualTo("read 3");

        inTransaction(() -> cache.changed(campaign), false);
        assertThat(cache.get(campaign)).isEqualTo("read 3");
    }

    @Test
    void severalChangesInOneTransactionForgetEachCampaignOnce() {
        cache.get(campaign);
        cache.get(other);
        inTransaction(() -> {
            cache.changed(campaign);
            cache.changed(campaign);
            cache.changed(other);
            assertThat(TransactionSynchronizationManager.getSynchronizations()).hasSize(1);
        }, true);
        assertThat(cache.kept()).isZero();
    }

    @Test
    void withoutATransactionAChangeForgetsAtOnce() {
        cache.get(campaign);
        cache.changed(campaign);
        assertThat(cache.kept()).isZero();
    }

    @Test
    void aLoadThatACommitOvertookIsNotKept() {
        whileReading = () -> cache.forget(campaign);

        assertThat(cache.get(campaign)).isEqualTo("read 1");
        assertThat(cache.kept()).isZero();
    }

    @Test
    void aLoadThatADeletionOvertookIsNotKept() {
        whileReading = () -> inTransaction(() -> cache.deleted(other), true);

        cache.get(campaign);
        assertThat(cache.kept()).isZero();
    }

    @Test
    void aCampaignThereIsNoneOfIsNotKept() {
        assertThat(cache.get(UUID.randomUUID())).isEqualTo("nothing");
        assertThat(cache.committed(UUID.randomUUID())).isEqualTo("nothing");
        assertThat(cache.kept()).isZero();
        assertThat(cache.loads()).isZero();
    }

    @Test
    void aTransactionThatWritesReadsWithoutKeeping_unlessItAsksForWhatIsCommitted() {
        TransactionSynchronizationManager.setActualTransactionActive(true);
        try {
            assertThat(cache.get(campaign)).isEqualTo("read 1");
            assertThat(cache.kept()).isZero();
            assertThat(cache.committed(campaign)).isEqualTo("read 2");
            assertThat(cache.kept()).isOne();
            assertThat(cache.get(campaign)).isEqualTo("read 2");
        } finally {
            TransactionSynchronizationManager.setActualTransactionActive(false);
        }
    }

    @Test
    void theCampaignIsForgottenBeforeAnyOtherWorkAfterTheCommit() {
        cache.get(campaign);
        boolean[] keptWhenTheOtherRan = {true};
        inTransaction(() -> {
            // registered first, at the default order, as the fog's recalculation request is
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    keptWhenTheOtherRan[0] = cache.kept() > 0;
                }
            });
            cache.changed(campaign);
        }, true);
        assertThat(keptWhenTheOtherRan[0]).isFalse();
    }

    @Test
    void aDeletedCampaignGoesOnceTheDeletionCommits() {
        cache.get(campaign);
        inTransaction(() -> cache.deleted(campaign), false);
        assertThat(cache.kept()).isOne();
        inTransaction(() -> cache.deleted(campaign), true);
        assertThat(cache.kept()).isZero();
    }

    /**
     * Runs {@code work} as in a transaction, and commits it or rolls it back: the synchronizations run in their order,
     * as Spring runs them.
     */
    static void inTransaction(Runnable work, boolean commit) {
        TransactionSynchronizationManager.initSynchronization();
        try {
            work.run();
            List<TransactionSynchronization> synchronizations = TransactionSynchronizationManager.getSynchronizations();
            if (commit) {
                synchronizations.forEach(TransactionSynchronization::afterCommit);
            }
            synchronizations.forEach(s -> s.afterCompletion(commit ? TransactionSynchronization.STATUS_COMMITTED
                    : TransactionSynchronization.STATUS_ROLLED_BACK));
        } finally {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }
}
