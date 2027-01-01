package se.eris.rrpg.remoterpg.service;

import org.springframework.test.util.ReflectionTestUtils;
import se.eris.rrpg.remoterpg.config.FogProperties;

import java.time.Duration;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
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
        SharedPlaces<Object> free = asked(places);
        int waits = 0;
        try (ExecutorService callers = Executors.newVirtualThreadPerTaskExecutor()) {
            UUID me = UUID.randomUUID();
            Deque<SharedPlaces.Place> mine = new ArrayDeque<>();
            for (int i = 0; i < FogProperties.DEFAULTS.requestThreads(); i++) {
                SharedPlaces.Place place = free.takeWithin(me, Duration.ofSeconds(10));
                assertThat(place).isNotNull();
                mine.add(place);
            }
            try {
                Future<?> asked = callers.submit(request);
                while (true) {
                    await().atMost(Duration.ofSeconds(10)).until(() -> asked.isDone() || free.waiting() > 0);
                    if (asked.isDone()) {
                        asked.get();
                        return waits;
                    }
                    waits++;
                    atWait.accept(waits);
                    // It gets one thread, having had less of them, and it is taken again as soon as it is done with it.
                    Future<SharedPlaces.Place> again = callers.submit(() -> free.take(me));
                    await().atMost(Duration.ofSeconds(10)).until(() -> free.waiting() == 2);
                    free.giveBack(mine.remove());
                    mine.add(again.get(10, TimeUnit.SECONDS));
                }
            } finally {
                mine.forEach(free::giveBack);
            }
        }
    }

    @SuppressWarnings("unchecked")
    private static SharedPlaces<Object> asked(Object places) {
        return (SharedPlaces<Object>) Objects.requireNonNull(ReflectionTestUtils.getField(places, "free"));
    }

    /** Forgets the logs of the fights on these maps, as a restart does: they are read from the database again. */
    public static void forgetFightLogs(CombatTracker combats, List<UUID> mapIds) {
        combats.forgetMaps(mapIds);
    }
}
