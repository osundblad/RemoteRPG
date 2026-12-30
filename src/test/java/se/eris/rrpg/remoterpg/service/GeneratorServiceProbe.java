package se.eris.rrpg.remoterpg.service;

import org.springframework.test.util.AopTestUtils;
import org.springframework.test.util.ReflectionTestUtils;
import se.eris.rrpg.remoterpg.store.CampaignOrder;

import java.time.Duration;
import java.util.Arrays;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

/** Holds back a change of a tables project at the point where it is to be saved. */
public final class GeneratorServiceProbe {

    private GeneratorServiceProbe() {
    }

    /** Holds the project's changes back until the lock is closed. */
    public static Held hold(GeneratorService generator, UUID projectId) {
        CampaignOrder changing = changing(generator);
        changing.lock(projectId);
        return () -> changing.unlock(projectId);
    }

    /** Whether a change of the project waits for the thread that holds it back, which asks this. */
    public static boolean waits(GeneratorService generator, UUID projectId) {
        Map<?, ?> turns = (Map<?, ?>) ReflectionTestUtils.getField(changing(generator), "turns");
        Object turn = Objects.requireNonNull(turns).get(projectId);
        return turn != null && (int) Objects.requireNonNull(ReflectionTestUtils.getField(turn, "users")) > 1;
    }

    /** What is held until it is closed, by the thread that took it. */
    public interface Held extends AutoCloseable {
        @Override
        void close();
    }

    /** Has a change wait so long at most for the others of its project; returns how long it did before. */
    public static Duration waitAtMost(GeneratorService generator, Duration most) {
        Object target = AopTestUtils.getTargetObject(generator);
        Duration before = (Duration) ReflectionTestUtils.getField(target, "longestWait");
        ReflectionTestUtils.setField(target, "longestWait", most);
        return before;
    }

    private static CampaignOrder changing(GeneratorService generator) {
        CampaignOrder changing = (CampaignOrder) ReflectionTestUtils.getField(
                AopTestUtils.<GeneratorService>getTargetObject(generator), "changing");
        assertThat(changing).isNotNull();
        return changing;
    }

    /** Has {@code change} wait to save its change of the project, and lets it go on once {@code meanwhile} is done. */
    public static void whileItWaits(GeneratorService generator, UUID projectId, Runnable change, Runnable meanwhile)
            throws InterruptedException {
        CampaignOrder changing = changing(generator);
        AtomicReference<Throwable> failure = new AtomicReference<>();
        Thread worker = Thread.ofPlatform().unstarted(change);
        worker.setUncaughtExceptionHandler((_, thrown) -> failure.set(thrown));
        changing.lock(projectId);
        try {
            worker.start();
            await().until(() -> !worker.isAlive() || worker.getState() == Thread.State.TIMED_WAITING
                    && Arrays.stream(worker.getStackTrace())
                    .anyMatch(frame -> frame.getClassName().equals(CampaignOrder.class.getName())));
            assertThat(worker.isAlive()).as("waits").isTrue();
            meanwhile.run();
        } finally {
            changing.unlock(projectId);
        }
        worker.join();
        assertThat(failure.get()).isNull();
    }
}
