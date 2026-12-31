package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.MockedStatic;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.security.LetIn;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockStatic;
import static se.eris.rrpg.remoterpg.QuickWaits.await;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/** Who has the turn to change the library, for how long, and what those who wait are told. */
class LibraryTurnsTests {

    private final LetIn letIn = mock(LetIn.class);
    private final PlayState state = mock(PlayState.class);
    private final LibraryTurns turns = new LibraryTurns(Duration.ofMillis(50), letIn, state);

    @BeforeEach
    void begin() {
        doAnswer(asked -> {
            asked.<Runnable>getArgument(0).run();
            return null;
        }).when(state).aside(any(Runnable.class));
        TransactionSynchronizationManager.initSynchronization();
    }

    @AfterEach
    void end() {
        RequestContextHolder.resetRequestAttributes();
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

    /** Whether the turn comes at once. */
    private boolean comes() {
        return turns.takeWithin(Duration.ZERO);
    }

    @Test
    void isKeptUntilTheTransactionEnds_thenGoesToTheNext() throws Exception {
        turns.take();
        turns.take(); // again, in the same transaction

        assertThat(another(this::comes)).isFalse();
        complete();
        assertThat(another(this::comes)).isTrue();
        assertThat(another(this::comes)).as("given back").isTrue();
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
    void whoseRequestNoLongerCounts_isRefused_andGivesItBack() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest();
        doThrow(new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Not logged in")).when(letIn).require(request);
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));

        refused(turns::take, HttpStatus.UNAUTHORIZED, "Not logged in");
        complete();

        assertThat(another(this::comes)).isTrue();
    }

    @Test
    void isGivenBack_whenItCannotBeKept() throws Exception {
        try (MockedStatic<TransactionSynchronizationManager> spring =
                     mockStatic(TransactionSynchronizationManager.class)) {
            spring.when(() -> TransactionSynchronizationManager.registerSynchronization(any()))
                    .thenThrow(new OutOfMemoryError("test"));
            assertThatThrownBy(turns::take).isInstanceOf(OutOfMemoryError.class);
        }

        assertThat(another(this::comes)).isTrue();
    }

    @Test
    void withoutATransaction_isNotKept() throws Exception {
        TransactionSynchronizationManager.clearSynchronization();

        assertThatThrownBy(turns::take).isInstanceOf(IllegalStateException.class);

        assertThat(another(this::comes)).isTrue();
    }

    /** One browser's changes do not fill the queue: past a few waiting it is refused, and others still wait theirs. */
    @Test
    void aBrowserHasOnlyAFewChangesWaiting() throws Exception {
        LibraryTurns patient = new LibraryTurns(Duration.ofSeconds(20), letIn, state);
        MockHttpSession busy = new MockHttpSession();
        patient.take();
        try (ExecutorService others = Executors.newCachedThreadPool()) {
            List<Future<?>> waiting = new ArrayList<>();
            for (int i = 0; i < LibraryTurns.MOST_WAITING; i++) {
                waiting.add(others.submit(() -> change(patient, busy)));
            }
            await().until(() -> patient.waiting() == LibraryTurns.MOST_WAITING);

            Future<?> tooMany = others.submit(() -> refused(() -> change(patient, busy),
                    HttpStatus.TOO_MANY_REQUESTS, "many changes"));
            tooMany.get(10, TimeUnit.SECONDS);
            waiting.add(others.submit(() -> change(patient, new MockHttpSession())));
            await().until(() -> patient.waiting() == LibraryTurns.MOST_WAITING + 1);

            complete();
            for (Future<?> one : waiting) {
                one.get(10, TimeUnit.SECONDS);
            }
        }
        assertThat(patient.browsersWaiting()).isZero();
    }

    /** A change by a request of the browser, in a transaction of its own. */
    private static void change(LibraryTurns turns, MockHttpSession browser) {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setSession(browser);
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
        TransactionSynchronizationManager.initSynchronization();
        try {
            turns.take();
        } finally {
            complete();
            RequestContextHolder.resetRequestAttributes();
        }
    }
}
