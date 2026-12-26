package se.eris.rrpg.remoterpg.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.security.LetIn;

import java.time.Duration;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.ReentrantLock;

/**
 * Whose turn it is to change the image library: one transaction at a time, those that wait in the order they came. What
 * a change looks at first (whether a picture is there already or in the trash, whether a label is still there) then
 * stays as it is until it is saved. A turn is asked for before the transaction's first statement, so that who waits
 * keeps no database connection (see {@code LazyConnections}), and in memory, as only one instance runs. Once somebody
 * has it, their request must still count as it was let in ({@link LetIn}): they may have lost their role meanwhile.
 */
@Component
public class LibraryTurns {

    private final ReentrantLock turn = new ReentrantLock(true);
    private final Duration longestWait;
    private final LetIn letIn;

    public LibraryTurns(@Value("${rrpg.library.longest-wait:10s}") Duration longestWait, LetIn letIn) {
        this.longestWait = longestWait;
        this.letIn = letIn;
    }

    /** Waits for the turn, which the transaction under way keeps until it ends; refused when it takes too long. */
    void take() {
        if (!taken(longestWait)) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "Others are changing the image library; try again in a moment");
        }
        keepUntilTheEnd();
        if (RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes asked) {
            letIn.require(asked.getRequest());
        }
    }

    /**
     * Takes the turn, as {@link #take} does, if it comes within {@code wait}; whether it did. Those who wait get it in
     * the order they came, so it comes soon also when somebody always waits.
     */
    boolean takeWithin(Duration wait) {
        if (!taken(wait)) {
            return false;
        }
        keepUntilTheEnd();
        return true;
    }

    private boolean taken(Duration wait) {
        try {
            return turn.tryLock(wait.toNanos(), TimeUnit.NANOSECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
    }

    private void keepUntilTheEnd() {
        boolean kept = false;
        try {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCompletion(int status) {
                    turn.unlock();
                }
            });
            kept = true;
        } finally {
            if (!kept) {
                turn.unlock(); // nothing would ever give it back, as without a transaction
            }
        }
    }

    /** How many wait for their turn. */
    int waiting() {
        return turn.getQueueLength();
    }
}
