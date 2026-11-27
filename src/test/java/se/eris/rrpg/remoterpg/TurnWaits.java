package se.eris.rrpg.remoterpg;

import se.eris.rrpg.remoterpg.store.CampaignOrder;

import java.time.Duration;
import java.util.Arrays;
import java.util.concurrent.Callable;
import java.util.concurrent.atomic.AtomicReference;

import static org.awaitility.Awaitility.await;

/**
 * Tells that a change runs into a campaign's turn that another holds: its thread is parked in
 * {@link CampaignOrder#lock}. Rather than giving it some time and seeing that it has not finished, which passes just
 * as well when the change has not started yet.
 */
final class TurnWaits {

    private TurnWaits() {
    }

    /** The task, noting the thread it runs on in {@code thread}. */
    static <T> Callable<T> noting(AtomicReference<Thread> thread, Callable<T> task) {
        return () -> {
            thread.set(Thread.currentThread());
            return task.call();
        };
    }

    /** Waits until the thread noted in {@code thread} is parked waiting for a campaign's turn. */
    static void awaitWaitingForTurn(AtomicReference<Thread> thread) {
        await("a thread waiting for the campaign's turn").atMost(Duration.ofSeconds(10))
                .pollInterval(Duration.ofMillis(5))
                .until(() -> thread.get() != null && waitsForTurn(thread.get()));
    }

    private static boolean waitsForTurn(Thread thread) {
        return thread.getState() == Thread.State.WAITING && Arrays.stream(thread.getStackTrace()).anyMatch(frame ->
                frame.getClassName().equals(CampaignOrder.class.getName()) && frame.getMethodName().equals("lock"));
    }
}
