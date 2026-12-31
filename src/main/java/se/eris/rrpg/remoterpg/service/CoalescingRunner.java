package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.slf4j.Logger;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.Executor;
import java.util.function.Consumer;

/**
 * Runs a task for a key on an executor, merging the requests for that key: at most one run per key is waiting or
 * running at a time. A request while a run waits to start is part of that run, since it has not looked at anything
 * yet; requests while a run is under way make one more run once it ends, which sees what they asked about. However
 * often a key is asked for, it is worked on one run after another, and never more often than the runs take.
 * <p>
 * Each further run goes to the back of the executor's queue, so one busy key does not keep the others waiting.
 *
 * @param <K> what a run is for, e.g. a map's id
 */
public final class CoalescingRunner<K> {

    private enum State { QUEUED, RUNNING, AGAIN }

    private final ConcurrentMap<K, State> states = new ConcurrentHashMap<>();
    private final Executor executor;
    private final Consumer<K> task;

    /**
     * @param task runs for a key; what it throws ends that run only (the task should report it itself)
     */
    public CoalescingRunner(Executor executor, Consumer<K> task) {
        this.executor = executor;
        this.task = task;
    }

    /**
     * A runner for work done in the background after a change commits: each run is a transaction of its own (a new one,
     * read-only with {@code readOnly}), and what it throws is logged as a warning, {@code failed} with the key for its
     * {@code {}}, and ends that run only.
     */
    public static <K> @NonNull CoalescingRunner<K> inOwnTransaction(Executor executor,
                                                                    PlatformTransactionManager transactions,
                                                                    boolean readOnly, Consumer<K> task, Logger log,
                                                                    String failed) {
        TransactionTemplate own = new TransactionTemplate(transactions);
        own.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        own.setReadOnly(readOnly);
        return new CoalescingRunner<>(executor, key -> {
            try {
                own.executeWithoutResult(_ -> task.accept(key));
            } catch (RuntimeException e) {
                log.warn(failed, key, e);
            }
        });
    }

    /** Asks for a run for the key: one is queued unless one is waiting already. */
    public void request(K key) {
        boolean[] queue = {false};
        states.compute(key, (_, state) -> {
            if (state == null) {
                queue[0] = true;
                return State.QUEUED;
            }
            return state == State.RUNNING ? State.AGAIN : state;
        });
        if (queue[0]) {
            executor.execute(() -> run(key));
        }
    }

    /** What a run is waiting or under way for. */
    public Set<K> unfinished() {
        return Set.copyOf(states.keySet());
    }

    /** Whether no run is waiting or under way. */
    public boolean idle() {
        return states.isEmpty();
    }

    private void run(K key) {
        states.put(key, State.RUNNING);
        try {
            task.accept(key);
        } finally {
            // Also when the task threw: a request made meanwhile still gets its run, and the key is not left queued.
            boolean[] again = {false};
            states.compute(key, (_, state) -> {
                if (state == State.AGAIN) {
                    again[0] = true;
                    return State.QUEUED;
                }
                return null;
            });
            if (again[0]) {
                executor.execute(() -> run(key));
            }
        }
    }
}
