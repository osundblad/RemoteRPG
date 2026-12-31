package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.awaitility.Awaitility.await;

/** A participant who asks for many boards at once has a few loaded at a time, and nobody else waits for that. */
@Timeout(30)
class BoardLoadsTests {

    private static final UUID ANNA = UUID.randomUUID();

    private final ExecutorService callers = Executors.newVirtualThreadPerTaskExecutor();
    private final AtomicInteger checks = new AtomicInteger();
    private final BoardLoads loads = new BoardLoads((Runnable) checks::incrementAndGet);

    @AfterEach
    void stop() {
        callers.shutdownNow();
    }

    private static boolean waitFor(CountDownLatch end) {
        try {
            return end.await(20, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            throw new IllegalStateException(e);
        }
    }

    @Test
    void thoseOfOneParticipantPastTheFirstFewWait_andNobodyElses() throws Exception {
        CountDownLatch end = new CountDownLatch(1);
        AtomicInteger underWay = new AtomicInteger();
        List<Future<Boolean>> asked = new ArrayList<>();
        for (int i = 0; i < 16; i++) {
            asked.add(callers.submit(() -> loads.of(ANNA, () -> {
                assertThat(underWay.incrementAndGet()).isLessThanOrEqualTo(BoardLoads.AT_ONCE);
                boolean ended = waitFor(end);
                underWay.decrementAndGet();
                return ended;
            })));
        }
        await().until(() -> loads.waiting(ANNA) == 16 - BoardLoads.AT_ONCE);

        assertThat(loads.of(UUID.randomUUID(), () -> "board")).isEqualTo("board");
        assertThat(checks).as("nobody has waited").hasValue(0);

        end.countDown();
        for (Future<Boolean> one : asked) {
            assertThat(one.get(10, TimeUnit.SECONDS)).isTrue();
        }
        assertThat(checks).as("who waited is checked again").hasValue(16 - BoardLoads.AT_ONCE);
        assertThat(loads.participants()).isZero();
        assertThat(loads.waiting(ANNA)).isZero();
    }

    @Test
    void whoIsNotLetInAnyMoreOnceTheyHaveWaitedGetsNoBoard() throws Exception {
        BoardLoads refusing = new BoardLoads((Runnable) () -> {
            throw new IllegalStateException("not let in");
        });
        CountDownLatch end = new CountDownLatch(1);
        List<Future<Boolean>> first = new ArrayList<>();
        for (int i = 0; i < BoardLoads.AT_ONCE; i++) {
            first.add(callers.submit(() -> refusing.of(ANNA, () -> waitFor(end))));
        }
        AtomicInteger loaded = new AtomicInteger();
        await().until(() -> refusing.participants() == 1);
        await().pollDelay(Duration.ofMillis(100)).until(() -> true);
        Future<Integer> late = callers.submit(() -> refusing.of(ANNA, loaded::incrementAndGet));
        await().until(() -> refusing.waiting(ANNA) == 1);
        end.countDown();

        assertThatThrownBy(() -> late.get(10, TimeUnit.SECONDS)).isInstanceOf(ExecutionException.class)
                .hasRootCauseMessage("not let in");
        assertThat(loaded).hasValue(0);
        for (Future<Boolean> one : first) {
            assertThat(one.get(10, TimeUnit.SECONDS)).isTrue();
        }
        assertThat(refusing.participants()).isZero();
    }
}
