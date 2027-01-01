package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.core.task.SimpleAsyncTaskExecutor;
import org.springframework.core.task.TaskRejectedException;
import se.eris.rrpg.remoterpg.TestTags;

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
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.awaitility.Awaitility.await;
import static org.mockito.Mockito.when;

/** Several changes of a tables project in a row have its campaigns' sheets worked out again together. */
@Tag(TestTags.SLOW)
class TableRefreshesTests {

    private final SimpleAsyncTaskExecutor executor = new SimpleAsyncTaskExecutor("test-refresh-");
    private final TableRefreshes refreshes = new TableRefreshes(executor, Duration.ofMillis(1), TableRefreshes.LONGEST_STOP);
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
        when(sheets.whoseWork(campaign)).thenReturn("anna");

        refreshes.again(sheets, publish).accept(campaign);

        await().until(() -> refreshes.projects() == 0);
        assertThat(sent).hasValue(2);
        verify(sheets, never()).refreshForTables(any(), any(), any());
    }

    @Test
    void whatCannotBeBegunIsForgotten() {
        TableRefreshes full = new TableRefreshes(_ -> {
            throw new TaskRejectedException("stopping");
        }, Duration.ofMillis(1), TableRefreshes.LONGEST_STOP);

        assertThatThrownBy(() -> full.changed(project, refreshed::add)).isInstanceOf(TaskRejectedException.class);
        assertThat(full.projects()).isZero();
    }

    @Test
    void whatChangedWhileItRestedIsGoneThroughWhenTheServerStops() {
        TableRefreshes resting = new TableRefreshes(executor, Duration.ofMinutes(1), TableRefreshes.LONGEST_STOP);
        resting.changed(project, refreshed::add);
        await().until(() -> refreshed.size() == 1);

        resting.changed(project, refreshed::add);
        resting.stop();

        assertThat(resting.projects()).as("the stop waited for it").isZero();
        assertThat(refreshed).containsExactly(project, project);
    }

    @Test
    void aStopDoesNotWaitLongForAProjectThatTakesLong() {
        CountDownLatch goOn = new CountDownLatch(1);
        Duration longest = Duration.ofMillis(300);
        TableRefreshes stopped = new TableRefreshes(executor, Duration.ofMillis(1), longest);
        stopped.changed(project, _ -> awaited(goOn));
        long from = System.nanoTime();

        stopped.stop();

        assertThat(Duration.ofNanos(System.nanoTime() - from))
                .isBetween(longest.minusMillis(100), longest.plusSeconds(2));
        goOn.countDown();
        await().until(() -> stopped.projects() == 0);
    }

    /** As a test's context does that is paused while another's is used. */
    @Test
    void projectsRestAgainAfterANewStart() throws Exception {
        TableRefreshes resting = new TableRefreshes(executor, Duration.ofMinutes(1), TableRefreshes.LONGEST_STOP);
        resting.start();
        resting.stop();
        assertThat(resting.isRunning()).isFalse();
        resting.start();
        assertThat(resting.isRunning()).isTrue();

        resting.changed(project, refreshed::add);
        await().until(() -> refreshed.size() == 1);
        resting.changed(project, refreshed::add);

        await("the project to rest").during(Duration.ofMillis(200)).until(() -> refreshed.size() == 1);
        resting.stop();
    }

    /** However many campaigns link the same two projects, few are sent their sheets once more at the same time. */
    @Test
    void fewCampaignsAreSentTheirSheetsOnceMoreAtTheSameTime() {
        CharacterSheets sheets = mock(CharacterSheets.class);
        AtomicInteger now = new AtomicInteger();
        AtomicInteger most = new AtomicInteger();
        doAnswer(_ -> {
            most.accumulateAndGet(now.incrementAndGet(), Math::max);
            Thread.sleep(30);
            now.decrementAndGet();
            return null;
        }).when(sheets).refreshCampaign(any(), any(), any());
        when(sheets.whoseWork(any())).thenAnswer(asked -> asked.getArgument(0).toString());
        Consumer<UUID> again = refreshes.again(sheets, _ -> {
        });

        for (int i = 0; i < 8; i++) {
            again.accept(UUID.randomUUID());
        }

        await().until(() -> refreshes.projects() == 0);
        assertThat(most).hasValue(TableRefreshes.AGAIN_AT_ONCE);
        verify(sheets, times(8)).refreshCampaign(any(), any(), any());
    }

    @Test
    void aCampaignWhoseOwnerCannotBeToldIsNotLeftOutForGood() {
        CharacterSheets sheets = mock(CharacterSheets.class);
        UUID campaign = UUID.randomUUID();
        when(sheets.whoseWork(campaign)).thenThrow(new IllegalStateException("Not now")).thenReturn("anna");
        Consumer<UUID> again = refreshes.again(sheets, _ -> {
        });

        again.accept(campaign);
        await().until(() -> refreshes.projects() == 0);
        verify(sheets, never()).refreshCampaign(any(), any(), any());
        again.accept(campaign);

        await().until(() -> refreshes.projects() == 0);
        verify(sheets).refreshCampaign(eq(campaign), any(), any());
    }

    /** Whoever has many campaigns has them go one at a time, and somebody else's goes beside them. */
    @Test
    void theCampaignsOfOneOwnerDoNotKeepAnothersWaiting() {
        CharacterSheets sheets = mock(CharacterSheets.class);
        UUID others = UUID.randomUUID();
        CountDownLatch goOn = new CountDownLatch(1);
        List<UUID> begun = new CopyOnWriteArrayList<>();
        doAnswer(call -> {
            begun.add(call.getArgument(0));
            goOn.await();
            return null;
        }).when(sheets).refreshCampaign(any(), any(), any());
        when(sheets.whoseWork(any())).thenAnswer(asked -> others.equals(asked.getArgument(0)) ? "bo" : "anna");
        Consumer<UUID> again = refreshes.again(sheets, _ -> {
        });

        for (int i = 0; i < 8; i++) {
            again.accept(UUID.randomUUID());
        }
        await().until(() -> begun.size() == 1);
        again.accept(others);

        await().untilAsserted(() -> assertThat(begun).contains(others));
        assertThat(begun).hasSize(2);
        goOn.countDown();
        await().until(() -> refreshes.projects() == 0);
        assertThat(begun).hasSize(9);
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
