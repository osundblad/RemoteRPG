package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.core.task.SimpleAsyncTaskExecutor;
import org.springframework.core.task.TaskRejectedException;

import java.time.Duration;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.function.Consumer;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.awaitility.Awaitility.await;

/** Several changes of a tables project in a row have its campaigns' sheets worked out again together. */
class TableRefreshesTests {

    private final SimpleAsyncTaskExecutor executor = new SimpleAsyncTaskExecutor("test-refresh-");
    private final TableRefreshes refreshes = new TableRefreshes(executor, Duration.ofMillis(1));
    private final List<UUID> refreshed = new CopyOnWriteArrayList<>();
    private final UUID project = UUID.randomUUID();

    TableRefreshesTests() {
        executor.setVirtualThreads(true);
        executor.setTaskTerminationTimeout(5_000);
    }

    @AfterEach
    void stop() {
        executor.close();
    }

    @Test
    void changesWhileAProjectIsGoneThroughAreGoneThroughTogether() {
        CountDownLatch goOn = new CountDownLatch(1);
        Consumer<UUID> refresh = id -> {
            refreshed.add(id);
            awaited(goOn);
        };
        refreshes.changed(project, refresh);
        await().until(() -> refreshed.size() == 1);
        for (int i = 0; i < 12; i++) {
            refreshes.changed(project, refresh);
        }
        UUID other = UUID.randomUUID();
        refreshes.changed(other, refresh);
        await().untilAsserted(() -> assertThat(refreshed).as("another project does not wait")
                .containsExactly(project, other));
        goOn.countDown();

        await().until(() -> refreshes.projects() == 0);
        assertThat(refreshed).containsExactly(project, other, project);
    }

    @Test
    void aProjectIsGoneThroughAgainAfterAFailure() {
        refreshes.changed(project, _ -> {
            throw new IllegalStateException("the database is away");
        });
        await().until(() -> refreshes.projects() == 0);

        refreshes.changed(project, refreshed::add);

        await().untilAsserted(() -> assertThat(refreshed).containsExactly(project));
    }

    /** A campaign sent sheets that may be old is sent them again, itself only, until they are not. */
    @Test
    void aCampaignSentOldSheetsIsSentThemOnceMore() {
        CharacterSheets sheets = mock(CharacterSheets.class);
        Consumer<CharacterSheets.Change> publish = _ -> {
        };
        UUID campaign = UUID.randomUUID();
        AtomicInteger sent = new AtomicInteger();
        doAnswer(call -> {
            if (sent.incrementAndGet() == 1) {
                call.<Consumer<UUID>>getArgument(2).accept(campaign); // old once more
            }
            return null;
        }).when(sheets).refreshCampaign(eq(campaign), eq(publish), any());

        refreshes.again(sheets, publish).accept(campaign);

        await().until(() -> refreshes.projects() == 0);
        assertThat(sent).hasValue(2);
        verify(sheets, never()).refreshForTables(any(), any(), any());
    }

    @Test
    void whatCannotBeBegunIsForgotten() {
        TableRefreshes full = new TableRefreshes(_ -> {
            throw new TaskRejectedException("stopping");
        }, Duration.ofMillis(1));

        assertThatThrownBy(() -> full.changed(project, refreshed::add)).isInstanceOf(TaskRejectedException.class);
        assertThat(full.projects()).isZero();
    }

    @Test
    void theRestEndsWhenTheServerStops() {
        TableRefreshes resting = new TableRefreshes(executor, Duration.ofMinutes(1));
        resting.changed(project, refreshed::add);
        await().until(() -> refreshed.size() == 1);

        resting.changed(project, refreshed::add);
        resting.stop();

        await().until(() -> resting.projects() == 0);
        assertThat(refreshed).as("not gone through again").hasSize(1);
    }

    @Test
    void aProjectRestsForLongerThanItTook() {
        assertThat(TableRefreshes.rest(Duration.ofMillis(5), TableRefreshes.SHORTEST_REST))
                .isEqualTo(Duration.ofSeconds(1));
        assertThat(TableRefreshes.rest(Duration.ofSeconds(2), TableRefreshes.SHORTEST_REST))
                .isEqualTo(Duration.ofSeconds(20));
        assertThat(TableRefreshes.rest(Duration.ofHours(2), TableRefreshes.SHORTEST_REST))
                .isEqualTo(Duration.ofMinutes(1));
    }

    private static void awaited(CountDownLatch latch) {
        try {
            latch.await();
        } catch (InterruptedException e) {
            throw new IllegalStateException(e);
        }
    }
}
