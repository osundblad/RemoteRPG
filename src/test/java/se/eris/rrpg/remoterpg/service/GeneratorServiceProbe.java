package se.eris.rrpg.remoterpg.service;

import org.springframework.test.util.AopTestUtils;
import org.springframework.test.util.ReflectionTestUtils;
import se.eris.rrpg.remoterpg.store.CampaignOrder;

import java.util.Arrays;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

/** Holds back a change of a tables project at the point where it is to be saved. */
public final class GeneratorServiceProbe {

    private GeneratorServiceProbe() {
    }

    /** Has {@code change} wait to save its change of the project, and lets it go on once {@code meanwhile} is done. */
    public static void whileItWaits(GeneratorService generator, UUID projectId, Runnable change, Runnable meanwhile)
            throws InterruptedException {
        CampaignOrder changing = (CampaignOrder) ReflectionTestUtils.getField(
                AopTestUtils.<GeneratorService>getTargetObject(generator), "changing");
        assertThat(changing).isNotNull();
        AtomicReference<Throwable> failure = new AtomicReference<>();
        Thread worker = Thread.ofPlatform().unstarted(change);
        worker.setUncaughtExceptionHandler((_, thrown) -> failure.set(thrown));
        changing.lock(projectId);
        try {
            worker.start();
            await().until(() -> !worker.isAlive() || worker.getState() == Thread.State.WAITING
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
