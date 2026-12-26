package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.Duration;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/** Who has the turn to change the library, for how long, and what those who wait are told. */
class LibraryTurnsTests {

    private final LibraryTurns turns = new LibraryTurns(Duration.ofMillis(50));

    @BeforeEach
    void begin() {
        TransactionSynchronizationManager.initSynchronization();
    }

    @AfterEach
    void end() {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }

    /** Ends the transaction under way, as Spring does. */
    private static void complete() {
        TransactionSynchronizationManager.getSynchronizations()
                .forEach(s -> s.afterCompletion(TransactionSynchronization.STATUS_ROLLED_BACK));
        TransactionSynchronizationManager.clearSynchronization();
    }

    /** What somebody else gets, in a transaction of their own. */
    private static <T> T another(Callable<T> asks) throws Exception {
        try (ExecutorService other = Executors.newSingleThreadExecutor()) {
            return other.submit(() -> {
                TransactionSynchronizationManager.initSynchronization();
                T got = asks.call();
                complete();
                return got;
            }).get(10, TimeUnit.SECONDS);
        }
    }

    @Test
    void isKeptUntilTheTransactionEnds_thenGoesToTheNext() throws Exception {
        turns.take();
        turns.take(); // again, in the same transaction

        assertThat(another(turns::takeIfFree)).isFalse();
        complete();
        assertThat(another(turns::takeIfFree)).isTrue();
        assertThat(another(turns::takeIfFree)).as("given back").isTrue();
    }

    @Test
    void whoWaitsTooLong_isAskedToTryAgain() throws Exception {
        turns.take();

        another(() -> {
            refused(turns::take, HttpStatus.TOO_MANY_REQUESTS, "Others are changing the image library");
            return null;
        });
        assertThat(turns.waiting()).isZero();
    }

    @Test
    void whoIsInterrupted_isRefused_andStaysInterrupted() throws Exception {
        assertThat(another(() -> {
            Thread.currentThread().interrupt();
            refused(turns::take, HttpStatus.TOO_MANY_REQUESTS, "Others are changing the image library");
            return Thread.interrupted();
        })).isTrue();
    }

    @Test
    void withoutATransaction_isNotKept() throws Exception {
        TransactionSynchronizationManager.clearSynchronization();

        assertThatThrownBy(turns::take).isInstanceOf(IllegalStateException.class);

        assertThat(another(turns::takeIfFree)).isTrue();
    }
}
