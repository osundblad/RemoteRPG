package se.eris.rrpg.remoterpg.service;

import org.springframework.test.util.ReflectionTestUtils;

import java.time.Duration;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.function.IntConsumer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

/** What tests outside the services' package ask of the threads that calculate: to have none free for a while. */
public final class FogThreadsProbe {

    private FogThreadsProbe() {
    }

    /**
     * Does {@code request} while every thread there is for what requests ask for is taken, and each time it waits for
     * one, {@code atWait} (with which wait it is, from 1), before it gets it. The threads are free again, and the
     * request has ended, when this returns: how many times it waited.
     */
    public static int atEachWait(FogThreads threads, Runnable request, IntConsumer atWait) throws Exception {
        Object places = ReflectionTestUtils.getField(threads, "requests");
        assertThat(places).isNotNull();
        Semaphore free = (Semaphore) ReflectionTestUtils.getField(places, "free");
        assertThat(free).isNotNull();
        int waits = 0;
        try (ExecutorService callers = Executors.newVirtualThreadPerTaskExecutor()) {
            assertThat(free.tryAcquire(FogThreads.REQUESTS_AT_ONCE, 10, TimeUnit.SECONDS)).isTrue();
            int mine = FogThreads.REQUESTS_AT_ONCE;
            try {
                Future<?> asked = callers.submit(request);
                while (true) {
                    await().atMost(Duration.ofSeconds(10)).until(() -> asked.isDone() || free.hasQueuedThreads());
                    if (asked.isDone()) {
                        asked.get();
                        return waits;
                    }
                    waits++;
                    atWait.accept(waits);
                    // It gets one thread, which is taken again as soon as it is done with it: places are given in turn.
                    Future<?> again = callers.submit(() -> free.acquireUninterruptibly());
                    await().atMost(Duration.ofSeconds(10)).until(() -> free.getQueueLength() == 2);
                    free.release();
                    mine--;
                    again.get(10, TimeUnit.SECONDS);
                    mine++;
                }
            } finally {
                free.release(mine);
            }
        }
    }

    /** Forgets the logs of the fights on these maps, as a restart does: they are read from the database again. */
    public static void forgetFightLogs(CombatTracker combats, List<UUID> mapIds) {
        combats.forgetMaps(mapIds);
    }
}
