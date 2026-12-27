package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.util.Deque;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.BiFunction;
import java.util.function.Function;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

/** Misses are counted per key within a window of time. */
class MissLimitTests {

    private final AtomicLong now = new AtomicLong(1_000_000);
    private final MissLimit limit = new MissLimit(3, Duration.ofMinutes(10), now::get);
    private final UUID campaign = UUID.randomUUID();

    @Test
    void isExhaustedAfterTheLimit_untilTheOldestMissLeavesTheWindow() {
        limit.miss(campaign);
        now.addAndGet(Duration.ofMinutes(5).toMillis());
        limit.miss(campaign);
        assertThat(limit.exhausted(campaign)).isFalse();
        limit.miss(campaign);
        assertThat(limit.exhausted(campaign)).isTrue();
        assertThat(limit.exhausted(UUID.randomUUID())).as("another campaign").isFalse();

        now.addAndGet(Duration.ofMinutes(5).toMillis()); // the first miss is ten minutes old
        assertThat(limit.exhausted(campaign)).isFalse();
    }

    /** A try is counted for every key or for none, and one given back is no miss. */
    @Test
    void triesAreTakenForAllKeysOrNone_andGivenBack() {
        UUID user = UUID.randomUUID();
        limit.miss(user);
        limit.miss(user);

        assertThat(limit.take(List.of(campaign, user))).isTrue();
        assertThat(limit.take(List.of(campaign, user))).as("the user has none left").isFalse();
        assertThat(limit.take(List.of(campaign))).isTrue();
        assertThat(limit.take(List.of(campaign))).as("the refused try did not count").isTrue();
        assertThat(limit.take(List.of(campaign))).isFalse();

        limit.giveBack(List.of(campaign, user));
        assertThat(limit.take(List.of(campaign, user))).isTrue();
        assertThat(limit.take(List.of(user))).isFalse();
    }

    @Test
    void aKeyWhoseOnlyTryIsGivenBackIsLetGo() {
        limit.take(List.of(campaign));
        limit.giveBack(List.of(campaign));
        limit.giveBack(List.of(campaign));

        assertThat(limit.size()).isZero();
    }

    /** A user who is deleted, say, is never asked about again. */
    @Test
    void keysNobodyAsksAboutAreLetGoOnceTheirMissesLeaveTheWindow() {
        limit.miss(UUID.randomUUID());
        limit.miss(UUID.randomUUID());
        now.addAndGet(Duration.ofMinutes(10).toMillis());

        limit.miss(campaign);

        assertThat(limit.size()).isEqualTo(1);
    }

    /**
     * The campaign is looked at by another thread while a miss is being counted for it, just after the miss found
     * the campaign's list of misses, whose only miss has left the window by then: the look drops that one and, with
     * the list empty, the list. The new miss must still count, rather than go into the list that was dropped.
     */
    @Test
    void aMissCountedWhileTheCampaignIsLookedAtIsKept() throws Exception {
        AtomicBoolean armed = new AtomicBoolean();
        AtomicReference<MissLimit> one = new AtomicReference<>();
        AtomicReference<FutureTask<Boolean>> look = new AtomicReference<>();
        // Wherever counting a miss finds the campaign's list, another thread looks at the campaign, once. A look that
        // waits for the miss to be counted (blocked on the map's lock of the key) is let wait, and goes on afterwards;
        // one that does not wait is let finish first, as the race would have it.
        Runnable lookMeanwhile = () -> {
            if (armed.getAndSet(false)) {
                FutureTask<Boolean> looking = new FutureTask<>(() -> one.get().exhausted(campaign));
                look.set(looking);
                Thread looker = Thread.ofPlatform().daemon().start(looking);
                await().atMost(Duration.ofSeconds(5)).pollInterval(Duration.ofMillis(1))
                        .until(() -> looking.isDone() || looker.getState() == Thread.State.BLOCKED);
            }
        };
        @SuppressWarnings("serial")
        ConcurrentHashMap<UUID, Deque<Long>> misses = new ConcurrentHashMap<>() {
            @Override
            public Deque<Long> computeIfAbsent(UUID key, Function<? super UUID, ? extends Deque<Long>> make) {
                Deque<Long> found = super.computeIfAbsent(key, make);
                lookMeanwhile.run();
                return found;
            }

            @Override
            public Deque<Long> compute(UUID key,
                                       BiFunction<? super UUID, ? super Deque<Long>, ? extends Deque<Long>> count) {
                return super.compute(key, (k, found) -> {
                    lookMeanwhile.run();
                    return count.apply(k, found);
                });
            }
        };
        one.set(new MissLimit(1, Duration.ofMinutes(10), now::get, misses));
        one.get().miss(campaign);
        now.addAndGet(Duration.ofMinutes(11).toMillis()); // that miss has left the window

        armed.set(true);
        one.get().miss(campaign);

        assertThat(look.get()).as("the campaign was looked at meanwhile").isNotNull();
        look.get().get(5, TimeUnit.SECONDS);
        assertThat(one.get().exhausted(campaign)).as("the miss counted meanwhile").isTrue();
    }
}
