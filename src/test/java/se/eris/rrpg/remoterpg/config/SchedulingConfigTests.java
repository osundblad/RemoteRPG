package se.eris.rrpg.remoterpg.config;

import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import se.eris.rrpg.remoterpg.service.OutageNotices;
import se.eris.rrpg.remoterpg.service.TelegramMessages;
import se.eris.rrpg.remoterpg.service.UnsavedCampaigns;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.store.DatabaseWatch;
import se.eris.rrpg.remoterpg.store.DelayedWrites;
import se.eris.rrpg.remoterpg.store.StoreProperties;

import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** Which threads the scheduled tasks run on. */
class SchedulingConfigTests {

    /** The other tasks ask the database, and may wait for it for long when it hangs: the very time these are for. */
    @Test
    void whatTellsThatTheGamesAreNotSavedDoesNotShareTheThreadOfTheOtherTasks() throws Exception {
        CompletableFuture<String> campaignsLookedOn = new CompletableFuture<>();
        CompletableFuture<String> adminsLookedOn = new CompletableFuture<>();
        DelayedWrites writes = mock(DelayedWrites.class);
        when(writes.unsavedFor(any())).thenAnswer(_ -> {
            campaignsLookedOn.complete(Thread.currentThread().getName());
            return Map.of();
        });
        TelegramMessages telegram = mock(TelegramMessages.class);
        when(telegram.enabled()).thenAnswer(_ -> {
            adminsLookedOn.complete(Thread.currentThread().getName());
            return false;
        });

        try (AnnotationConfigApplicationContext context = new AnnotationConfigApplicationContext()) {
            context.register(SchedulingConfig.class);
            context.registerBean(UnsavedCampaigns.class, () -> new UnsavedCampaigns(writes,
                    mock(ApplicationEventPublisher.class), new StoreProperties(null, null, null, null, null)));
            context.registerBean(OutageNotices.class, () -> new OutageNotices(mock(DatabaseWatch.class),
                    mock(UnsavedCampaigns.class), mock(Users.class), telegram, ""));
            context.refresh();

            assertThat(campaignsLookedOn.get(10, TimeUnit.SECONDS)).startsWith("app-watch-");
            assertThat(adminsLookedOn.get(10, TimeUnit.SECONDS)).startsWith("app-watch-");
            assertThat(context.getBean(SchedulingConfig.WATCHES, ThreadPoolTaskScheduler.class)
                    .getScheduledThreadPoolExecutor().getCorePoolSize()).as("one for each").isEqualTo(2);
        }
    }
}
