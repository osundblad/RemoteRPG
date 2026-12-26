package se.eris.rrpg.remoterpg.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.server.ResponseStatusException;

import java.time.Duration;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.ReentrantLock;

/**
 * Whose turn it is to change the image library: one transaction at a time, those that wait in the order they came. What
 * a change looks at first (whether a picture is there already or in the trash, whether a label is still there) then
 * stays as it is until it is saved. A turn is asked for before the transaction's first statement, so that who waits
 * keeps no database connection (see {@code LazyConnections}), and in memory, as only one instance runs.
 */
@Component
public class LibraryTurns {

    private final ReentrantLock turn = new ReentrantLock(true);
    private final Duration longestWait;

    public LibraryTurns(@Value("${rrpg.library.longest-wait:10s}") Duration longestWait) {
        this.longestWait = longestWait;
    }

    /** Waits for the turn, which the transaction under way keeps until it ends; refused when it takes too long. */
    void take() {
        boolean taken = false;
        try {
            taken = turn.tryLock(longestWait.toNanos(), TimeUnit.NANOSECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        if (!taken) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "Others are changing the image library; try again in a moment");
        }
        keepUntilTheEnd();
    }

    /** Takes the turn, as {@link #take} does, if nobody has it or waits for it; whether it did. */
    boolean takeIfFree() {
        if (turn.hasQueuedThreads() || !turn.tryLock()) {
            return false;
        }
        keepUntilTheEnd();
        return true;
    }

    private void keepUntilTheEnd() {
        try {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCompletion(int status) {
                    turn.unlock();
                }
            });
        } catch (RuntimeException e) {
            turn.unlock(); // no transaction, which would never give it back
            throw e;
        }
    }

    /** How many wait for their turn. */
    int waiting() {
        return turn.getQueueLength();
    }
}
