package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.slf4j.Logger;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.TransactionStatus;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.Queue;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Consumer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class CoalescingRunnerTests {

    /** An executor that only queues: the test runs what is queued, one at a time, when it says. */
    private final Queue<Runnable> queued = new ArrayDeque<>();
    private final List<String> ran = new ArrayList<>();

    private CoalescingRunner<String> runner(Consumer<String> task) {
        return new CoalescingRunner<>(queued::add, task);
    }

    private void runNext() {
        queued.remove().run();
    }

    @Test
    void requestsWhileARunWaitsAreThatRun() {
        CoalescingRunner<String> runner = runner(ran::add);

        runner.request("map");
        runner.request("map");
        runner.request("map");

        assertThat(queued).hasSize(1);
        runNext();
        assertThat(ran).containsExactly("map");
        assertThat(queued).isEmpty();
        assertThat(runner.idle()).isTrue();
    }

    @Test
    void requestsWhileARunIsUnderWayMakeExactlyOneMoreRun() {
        AtomicReference<CoalescingRunner<String>> self = new AtomicReference<>();
        AtomicInteger runs = new AtomicInteger();
        self.set(runner(key -> {
            if (runs.incrementAndGet() == 1) {
                // asked for again three times while the first run is under way
                self.get().request(key);
                self.get().request(key);
                self.get().request(key);
            }
        }));

        self.get().request("map");
        runNext();

        assertThat(queued).hasSize(1);
        assertThat(self.get().idle()).isFalse();
        runNext();
        assertThat(runs).hasValue(2);
        assertThat(queued).isEmpty();
        assertThat(self.get().idle()).isTrue();
    }

    @Test
    void keysRunOnTheirOwn_andAFurtherRunGoesToTheBackOfTheQueue() {
        AtomicReference<CoalescingRunner<String>> self = new AtomicReference<>();
        self.set(runner(key -> {
            ran.add(key);
            if (key.equals("busy") && ran.size() == 1) {
                self.get().request("busy");
            }
        }));

        self.get().request("busy");
        self.get().request("other");
        runNext(); // busy, asked for again while running
        runNext(); // other, queued before busy's second run
        runNext();

        assertThat(ran).containsExactly("busy", "other", "busy");
    }

    @Test
    void aFailingRunEndsOnlyThatRun() {
        CoalescingRunner<String> runner = runner(key -> {
            ran.add(key);
            if (ran.size() == 1) {
                throw new IllegalStateException("broken");
            }
        });

        runner.request("map");
        assertThatThrownBy(this::runNext).hasMessage("broken");
        assertThat(runner.idle()).isTrue();

        runner.request("map");
        runNext();
        assertThat(ran).containsExactly("map", "map");
    }

    /** Even what no task should throw (an Error): a request made during that run still gets the run after it. */
    @Test
    void aRequestDuringAFailingRunStillGetsItsRun() {
        AtomicReference<CoalescingRunner<String>> self = new AtomicReference<>();
        self.set(runner(key -> {
            ran.add(key);
            if (ran.size() == 1) {
                self.get().request(key);
                throw new StackOverflowError("broken");
            }
        }));

        self.get().request("map");
        assertThatThrownBy(this::runNext).isInstanceOf(StackOverflowError.class);

        assertThat(queued).hasSize(1);
        runNext();
        assertThat(ran).containsExactly("map", "map");
        assertThat(self.get().idle()).isTrue();
    }

    /** On real threads: many requests from many threads, and every one is followed by a run that starts after it. */
    @Test
    void everyRequestIsFollowedByARunThatStartsAfterIt() throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(4);
        AtomicInteger requested = new AtomicInteger();
        AtomicInteger seenByLastRun = new AtomicInteger();
        AtomicInteger runs = new AtomicInteger();
        CoalescingRunner<String> runner = new CoalescingRunner<>(pool, key -> {
            runs.incrementAndGet();
            seenByLastRun.set(requested.get());
        });
        CountDownLatch done = new CountDownLatch(8);
        try (ExecutorService callers = Executors.newFixedThreadPool(8)) {
            for (int t = 0; t < 8; t++) {
                callers.execute(() -> {
                    for (int i = 0; i < 1000; i++) {
                        requested.incrementAndGet();
                        runner.request("map");
                    }
                    done.countDown();
                });
            }
            assertThat(done.await(10, TimeUnit.SECONDS)).isTrue();
        }
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
        while (!runner.idle() && System.nanoTime() < deadline) {
            Thread.onSpinWait();
        }
        pool.shutdown();

        assertThat(runner.idle()).isTrue();
        assertThat(seenByLastRun).hasValue(8000); // the last run started after the last request
        assertThat(runs.get()).isLessThan(8000);
    }

    @Test
    void inItsOwnTransaction_eachRunIsANewTransaction_andAFailureIsLoggedAndRolledBack() {
        PlatformTransactionManager transactions = mock(PlatformTransactionManager.class);
        TransactionStatus status = mock(TransactionStatus.class);
        when(transactions.getTransaction(any())).thenReturn(status);
        Logger log = mock(Logger.class);
        IllegalStateException failure = new IllegalStateException("broken");
        CoalescingRunner<String> runner = CoalescingRunner.inOwnTransaction(queued::add, transactions, true, key -> {
            ran.add(key);
            if (key.equals("bad")) {
                throw failure;
            }
        }, log, "Working on {} failed");

        runner.request("good");
        runNext();
        runner.request("bad");
        runNext();

        assertThat(ran).containsExactly("good", "bad");
        ArgumentCaptor<TransactionDefinition> definition = ArgumentCaptor.forClass(TransactionDefinition.class);
        verify(transactions, times(2)).getTransaction(definition.capture());
        assertThat(definition.getAllValues()).allSatisfy(d -> {
            assertThat(d.getPropagationBehavior()).isEqualTo(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
            assertThat(d.isReadOnly()).isTrue();
        });
        verify(transactions).commit(status);
        verify(transactions).rollback(status);
        verify(log).warn("Working on {} failed", "bad", failure);
        assertThat(runner.idle()).isTrue();
    }
}
