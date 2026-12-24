package se.eris.rrpg.remoterpg.store;

import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.AbstractPlatformTransactionManager;
import org.springframework.transaction.support.DefaultTransactionStatus;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.ArrayList;
import java.util.List;

/**
 * Transactions without a database: Spring's own handling of them (synchronizations, read-only, propagation), so the
 * store's units of work run as in the server. Counts the commits and rollbacks.
 */
final class FakeTransactions extends AbstractPlatformTransactionManager {

    int commits;
    int rollbacks;
    /** How long each transaction could take, in seconds; -1 for as long as it needs. */
    final List<Integer> timeouts = new ArrayList<>();
    /** Whether this thread is in a transaction. */
    private final ThreadLocal<Boolean> active = ThreadLocal.withInitial(() -> false);

    @Override
    protected Object doGetTransaction() {
        return active.get();
    }

    @Override
    protected boolean isExistingTransaction(Object transaction) {
        return (Boolean) transaction;
    }

    @Override
    protected void doBegin(Object transaction, TransactionDefinition definition) {
        timeouts.add(definition.getTimeout());
        active.set(true);
    }

    @Override
    protected void doCleanupAfterCompletion(Object transaction) {
        active.set(false);
    }

    @Override
    protected void doCommit(DefaultTransactionStatus status) {
        commits++;
    }

    @Override
    protected void doRollback(DefaultTransactionStatus status) {
        rollbacks++;
    }

    @Override
    protected void doSetRollbackOnly(DefaultTransactionStatus status) {
    }

    @Override
    protected Object doSuspend(Object transaction) {
        active.set(false);
        return true;
    }

    @Override
    protected void doResume(Object transaction, Object suspendedResources) {
        active.set(true);
    }

    /** Runs {@code work} in a transaction that commits, unless it throws. */
    void inTransaction(Runnable work) {
        new TransactionTemplate(this).executeWithoutResult(_ -> work.run());
    }

    /** Runs {@code work} in a read-only transaction. */
    void readOnly(Runnable work) {
        TransactionTemplate template = new TransactionTemplate(this);
        template.setReadOnly(true);
        template.executeWithoutResult(_ -> work.run());
    }

    /** Runs {@code work} in a transaction that rolls back. */
    void rolledBack(Runnable work) {
        new TransactionTemplate(this).executeWithoutResult(status -> {
            work.run();
            status.setRollbackOnly();
        });
    }
}
