package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.JdbcTemplate;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.repository.FogStateRepository;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.store.CampaignOrder;
import se.eris.rrpg.remoterpg.store.TestPlayState;

import java.time.Clock;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CancellationException;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;
import java.util.concurrent.locks.LockSupport;
import java.util.function.BooleanSupplier;
import java.util.function.Function;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.awaitility.Awaitility.await;
import static org.mockito.Mockito.mock;

/** Neither a campaign whose turn is taken nor a map that takes long holds up the fog and the light of the others. */
@Timeout(60)
class FogThreadsTests {

    private static final UUID MINE = UUID.randomUUID();
    private static final UUID THEIRS = UUID.randomUUID();

    private final ExecutorService runs = Executors.newVirtualThreadPerTaskExecutor();
    private final ExecutorService background = named("background");
    private final ExecutorService requests = named("requests");
    private final ExecutorService heavy = named("heavy");
    private final CampaignOrder turns = new CampaignOrder();
    private final FogThreads threads = new FogThreads(runs, background, requests, heavy, turns);

    private static ExecutorService named(String name) {
        return Executors.newFixedThreadPool(2, work -> new Thread(work, name));
    }

    @AfterEach
    void stop() {
        List.of(runs, background, requests, heavy).forEach(ExecutorService::shutdownNow);
    }

    @ParameterizedTest
    @CsvSource({"6, 0, 2000, false", "8, 20, 300, false", "100, 0, 0, false", "0, 40, 2000, false", "0, 60, 2000, true",
            "500, 0, 0, true", "150, 0, 500, true", "0, 50, 1900, false", "25, 25, 1900, true", "5, 5, 2000, false",
            "3, 23, 2000, true"})
    void aMapIsHeavyByItsPcsLampsAndWallsTogether(int eyes, int lamps, int walls, boolean isHeavy) {
        assertThat(FogThreads.isHeavy(eyes, lamps, walls, List.of())).isEqualTo(isHeavy);
    }

    @Test
    void whatIsHeavyHasThreadsOfItsOwn_andSoHaveRequests_whichNeverCalculateThemselves() {
        assertThat(threads.inBackground(MINE, false, FogThreadsTests::thread)).isEqualTo("background");
        assertThat(threads.inBackground(MINE, true, FogThreadsTests::thread)).isEqualTo("heavy");
        assertThat(threads.onRequest(MINE, true, FogThreadsTests::thread)).isEqualTo("heavy");
        assertThat(threads.onRequest(MINE, false, FogThreadsTests::thread)).isEqualTo("requests");
    }

    @Test
    void whatIsNotDoneInAMomentIsBegunAgainAsAHeavyOne() {
        Duration most = Duration.ofSeconds(2);
        for (boolean onRequest : List.of(false, true)) {
            List<String> tried = new ArrayList<>();
            Function<Duration, FogThreads.Result<String>> slow = limit -> {
                tried.add(thread() + " " + limit.toMillis());
                return new FogThreads.Result<>("within " + limit.toMillis(), limit.equals(most));
            };
            String result = onRequest ? threads.onRequest(MINE, false, most, slow)
                    : threads.inBackground(MINE, false, most, slow);
            assertThat(result).isEqualTo("within 2000");
            assertThat(tried).containsExactly((onRequest ? "requests" : "background") + " 300", "heavy 2000");
        }
        assertThat(threads.<String>onRequest(MINE, true, most, limit -> new FogThreads.Result<>(thread(), false)))
                .as("what looks heavy is not tried elsewhere first").isEqualTo("heavy");
        assertThat(threads.<String>onRequest(MINE, false, most, limit -> new FogThreads.Result<>(thread(), true)))
                .isEqualTo("requests");
    }

    private static String thread() {
        return Thread.currentThread().getName();
    }

    @Test
    void whatTheWorkThrowsIsThrown_andTheNextIsDone() {
        assertThatThrownBy(() -> threads.onRequest(MINE, true, () -> {
            throw new IllegalArgumentException("broken");
        })).isInstanceOf(IllegalArgumentException.class).hasMessage("broken");

        assertThat(threads.onRequest(MINE, true, () -> "done")).isEqualTo("done");
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void aCampaignHasOneMapWorkedOutAtATime_soAnothersIsNotBehindAllOfThem(boolean isHeavy) throws Exception {
        CountDownLatch end = new CountDownLatch(1);
        CountDownLatch started = new CountDownLatch(1);
        List<Future<Boolean>> mine = List.of(1, 2, 3, 4).stream().map(_ -> runs.submit(() ->
                threads.inBackground(MINE, isHeavy, () -> {
                    started.countDown();
                    return waitFor(end);
                }))).toList();
        assertThat(started.await(10, TimeUnit.SECONDS)).isTrue();

        assertThat(runs.submit(() -> threads.inBackground(THEIRS, isHeavy, () -> "theirs")).get(10, TimeUnit.SECONDS))
                .isEqualTo("theirs");

        end.countDown();
        for (Future<Boolean> one : mine) {
            assertThat(one.get(10, TimeUnit.SECONDS)).isTrue();
        }
    }

    @Test
    void aCampaignHasOneRequestForAHeavyMapWorkedOutAtATime() throws Exception {
        CountDownLatch end = new CountDownLatch(1);
        CountDownLatch started = new CountDownLatch(1);
        List<Future<Boolean>> mine = List.of(1, 2, 3).stream().map(_ -> runs.submit(() ->
                threads.onRequest(MINE, true, () -> {
                    started.countDown();
                    return waitFor(end);
                }))).toList();
        assertThat(started.await(10, TimeUnit.SECONDS)).isTrue();

        assertThat(runs.submit(() -> threads.onRequest(THEIRS, true, () -> "theirs")).get(10, TimeUnit.SECONDS))
                .isEqualTo("theirs");

        end.countDown();
        for (Future<Boolean> one : mine) {
            assertThat(one.get(10, TimeUnit.SECONDS)).isTrue();
        }
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void aRunThatWaitsForAPlaceLeavesItsCampaignsTurnFree(boolean isHeavy) throws Exception {
        CountDownLatch end = new CountDownLatch(1);
        CountDownLatch started = new CountDownLatch(FogThreads.AT_ONCE);
        for (int i = 0; i < FogThreads.AT_ONCE; i++) {
            runs.submit(() -> threads.inBackground(UUID.randomUUID(), isHeavy, () -> {
                started.countDown();
                return waitFor(end);
            }));
        }
        assertThat(started.await(10, TimeUnit.SECONDS)).isTrue();

        CountDownLatch asked = new CountDownLatch(1);
        Future<?> theirs = runs.submit(() -> {
            asked.countDown();
            threads.inTurn(THEIRS, hasHeavy -> hasHeavy == isHeavy && threads.calculate(isHeavy, () -> true));
        });
        assertThat(asked.await(10, TimeUnit.SECONDS)).isTrue();
        await().pollDelay(Duration.ofMillis(300)).atMost(Duration.ofSeconds(10)).until(() -> freeNow(THEIRS));
        assertThat(theirs.isDone()).as("there is no place yet").isFalse();

        end.countDown();
        theirs.get(10, TimeUnit.SECONDS);
        assertThat(turns.remembered()).isZero();
    }

    /** Whether the campaign's turn could be taken, for a command. */
    private boolean freeNow(UUID campaign) {
        if (!turns.tryLock(campaign)) {
            return false;
        }
        turns.unlock(campaign);
        return true;
    }

    @Test
    void runsThatWaitForTheirCampaignsTurnLeaveThePlacesToOthers() throws Exception {
        List<UUID> busy = List.of(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID());
        busy.forEach(turns::lock);
        List<? extends Future<?>> waiting = busy.stream()
                .map(campaign -> runs.submit(() -> threads.inTurn(campaign, _ -> true))).toList();

        runs.submit(() -> threads.inTurn(THEIRS, _ -> true)).get(10, TimeUnit.SECONDS);

        assertThat(waiting).noneMatch(Future::isDone);
        busy.forEach(turns::unlock);
        for (Future<?> one : waiting) {
            one.get(10, TimeUnit.SECONDS);
        }
        assertThat(turns.remembered()).isZero();
    }

    /**
     * So many commands of so many milliseconds always wait for the turn, and a run for each of so many maps, while so
     * many other campaigns want the places all the time.
     */
    @ParameterizedTest
    @CsvSource({"40, 5, 1, 0", "60, 5, 12, 0", "40, 30, 1, 12"})
    void theRunsOfACampaignWhoseTurnIsAlwaysTakenGetDone(int commands, int millis, int maps, int campaigns)
            throws Exception {
        AtomicBoolean over = new AtomicBoolean();
        List<Future<?>> others = new ArrayList<>();
        for (int i = 0; i < commands; i++) {
            others.add(runs.submit(() -> {
                while (!over.get()) {
                    turns.lock(MINE);
                    try {
                        LockSupport.parkNanos(millis * 1_000_000L);
                    } finally {
                        turns.unlock(MINE);
                    }
                }
            }));
        }
        for (int i = 0; i < campaigns; i++) {
            UUID other = UUID.randomUUID();
            others.add(runs.submit(() -> {
                while (!over.get()) {
                    threads.inBackground(other, false, () -> {
                        LockSupport.parkNanos(300_000_000);
                        return true;
                    });
                }
            }));
        }
        try {
            await().until(() -> !freeNow(MINE));
            List<? extends Future<?>> mine = IntStream.range(0, maps)
                    .mapToObj(_ -> runs.submit(() -> threads.inTurn(MINE, _ -> true))).toList();
            for (Future<?> one : mine) {
                one.get(25, TimeUnit.SECONDS);
            }
        } finally {
            over.set(true);
        }
        for (Future<?> one : others) {
            one.get(10, TimeUnit.SECONDS);
        }
        assertThat(turns.remembered()).isZero();
    }

    /**
     * A run waits for a place behind the other campaigns once, not once more for each of the light runs and loads of
     * its own campaign that wait too: also when it keeps the turn meanwhile, and the campaign's commands wait for it.
     */
    @Test
    void aRunIsNotBehindTheRestOfItsCampaign() throws Exception {
        AtomicBoolean over = new AtomicBoolean();
        List<Future<?>> others = new ArrayList<>();
        for (int i = 0; i < 20; i++) {
            others.add(runs.submit(() -> {
                while (!over.get()) {
                    turns.lock(MINE);
                    try {
                        LockSupport.parkNanos(20_000_000);
                    } finally {
                        turns.unlock(MINE);
                    }
                }
            }));
        }
        for (int i = 0; i < 20; i++) {
            UUID campaign = i < 12 ? UUID.randomUUID() : MINE;
            others.add(runs.submit(() -> {
                while (!over.get()) {
                    threads.inBackground(campaign, false, () -> {
                        LockSupport.parkNanos(200_000_000);
                        return true;
                    });
                }
            }));
        }
        AtomicLong worst = new AtomicLong();
        others.add(runs.submit(() -> {
            while (!over.get()) {
                long asked = System.nanoTime();
                turns.lock(MINE);
                turns.unlock(MINE);
                worst.accumulateAndGet(System.nanoTime() - asked, Math::max);
            }
        }));
        try {
            await().until(() -> !freeNow(MINE));
            runs.submit(() -> threads.inTurn(MINE, _ -> true)).get(20, TimeUnit.SECONDS);
        } finally {
            over.set(true);
        }
        for (Future<?> one : others) {
            one.get(20, TimeUnit.SECONDS);
        }
        assertThat(Duration.ofNanos(worst.get())).isLessThan(Duration.ofSeconds(5));
        assertThat(turns.remembered()).isZero();
    }

    /** One load of its campaign has a place and another waits for that, while the other place is free. */
    @Test
    void aRequestThatHasTheTurnIsNotBehindTheLoadsOfItsCampaign() throws Exception {
        CountDownLatch end = new CountDownLatch(1);
        CountDownLatch started = new CountDownLatch(1);
        List<Future<Boolean>> loads = new ArrayList<>();
        for (int i = 0; i < 2; i++) {
            loads.add(runs.submit(() -> threads.onRequest(MINE, true, () -> {
                started.countDown();
                return waitFor(end);
            })));
        }
        try {
            assertThat(started.await(10, TimeUnit.SECONDS)).isTrue();
            Future<String> request = runs.submit(() -> {
                turns.lock(MINE);
                try {
                    return threads.onRequestInTurn(true, Duration.ofSeconds(1),
                            _ -> new FogThreads.Result<>("seen", true));
                } finally {
                    turns.unlock(MINE);
                }
            });
            assertThat(request.get(10, TimeUnit.SECONDS)).isEqualTo("seen");
            assertThat(loads).noneMatch(Future::isDone);
        } finally {
            end.countDown();
        }
        for (Future<Boolean> load : loads) {
            assertThat(load.get(10, TimeUnit.SECONDS)).isTrue();
        }
    }

    @Test
    void anOrdinaryMapIsNotBehindTheHeavyOneOfItsCampaign() throws Exception {
        CountDownLatch end = new CountDownLatch(1);
        CountDownLatch started = new CountDownLatch(FogThreads.AT_ONCE);
        List<Future<Boolean>> loads = new ArrayList<>();
        for (int i = 0; i < FogThreads.AT_ONCE; i++) {
            loads.add(runs.submit(() -> threads.onRequest(UUID.randomUUID(), true, () -> {
                started.countDown();
                return waitFor(end);
            })));
        }
        assertThat(started.await(10, TimeUnit.SECONDS)).isTrue();
        CountDownLatch looked = new CountDownLatch(1);
        Future<?> heavyMap = runs.submit(() -> threads.inTurn(MINE, isHeavy -> {
            looked.countDown();
            return isHeavy;
        }));
        assertThat(looked.await(10, TimeUnit.SECONDS)).isTrue();

        runs.submit(() -> threads.inTurn(MINE, _ -> true)).get(10, TimeUnit.SECONDS);
        assertThat(heavyMap.isDone()).isFalse();

        end.countDown();
        for (Future<Boolean> load : loads) {
            assertThat(load.get(10, TimeUnit.SECONDS)).isTrue();
        }
        heavyMap.get(10, TimeUnit.SECONDS);
    }

    /** Before it begins, or while it waits for the turn. */
    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void aRunThatIsInterruptedEnds_asTheServerStops(boolean waiting) throws Exception {
        CountDownLatch started = new CountDownLatch(1);
        AtomicReference<Thread> thread = new AtomicReference<>();
        turns.lock(MINE);
        Future<?> run = runs.submit(() -> {
            thread.set(Thread.currentThread());
            if (!waiting) {
                Thread.currentThread().interrupt();
            }
            started.countDown();
            threads.inTurn(MINE, _ -> true);
        });
        assertThat(started.await(10, TimeUnit.SECONDS)).isTrue();
        if (waiting) {
            await().until(() -> thread.get().getState() == Thread.State.WAITING
                    || thread.get().getState() == Thread.State.TIMED_WAITING);
            thread.get().interrupt();
        }
        turns.unlock(MINE);

        assertThatThrownBy(() -> run.get(10, TimeUnit.SECONDS)).hasCauseInstanceOf(CancellationException.class);
        assertThat(turns.remembered()).isZero();
    }

    @Test
    void aRunForAHeavyMapIsDoneAgainWithAPlaceForOne_inTheCampaignsTurn() {
        List<Boolean> places = new ArrayList<>();
        threads.inTurn(MINE, isHeavy -> {
            places.add(isHeavy);
            assertThat(threads.calculate(isHeavy, FogThreadsTests::thread)).isEqualTo(isHeavy ? "heavy" : "background");
            assertThat(turns.remembered()).isEqualTo(1);
            return isHeavy;
        });
        assertThat(places).containsExactly(false, true);
        assertThat(turns.remembered()).isZero();
    }

    @Test
    void whatARunThrowsIsThrown_andItsPlaceAndTurnAreGivenBack() {
        for (int i = 0; i <= FogThreads.AT_ONCE; i++) { // one more than there are places
            assertThatThrownBy(() -> threads.inTurn(MINE, _ -> {
                throw new IllegalStateException("broken");
            })).isInstanceOf(IllegalStateException.class);
        }
        assertThat(turns.remembered()).isZero();
        assertThat(threads.inBackground(THEIRS, false, () -> "done")).isEqualTo("done");
    }

    private static boolean waitFor(CountDownLatch latch) {
        try {
            return latch.await(30, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Two maps of a campaign whose turn is taken wait for it, as many as there are threads for the background. */
    @Test
    void theFogAndLightOfOthersAreWorkedOutWhileACampaignsTurnIsTaken() throws Exception {
        TestPlayState play = new TestPlayState();
        GameSession busy = new GameSession("Busy", "BUSY");
        GameSession other = new GameSession("Other", "OTHER");
        GameMap first = map(busy, 0);
        GameMap second = map(busy, 1);
        GameMap theirs = map(other, 0);
        FogThreads threads = new FogThreads(runs, background, requests, heavy, play.order());
        play.campaign(busy.getId(), busy, first, second, pc(first), pc(second));
        play.campaign(other.getId(), other, theirs, pc(theirs));
        BoardCaches caches = new BoardCaches(new TokenCache(play.state()), new WallCache(play.state()),
                new ObjectCache(play.state()), new StrokeCache(play.state()), new NoteCache(play.state()),
                new FloorCache(play.state()));
        GameMapRepository maps = new GameMapRepository(play.state(), mock(JdbcTemplate.class));
        FogStateRepository states = new FogStateRepository(play.state());
        ApplicationEventPublisher events = mock(ApplicationEventPublisher.class);
        FogService fog = new FogService(maps, states, events, play.transactions(), threads, caches, play.state(),
                new LightChanges(events), new UndoStash(Duration.ofMinutes(30), 50, Clock.systemUTC()));
        LightService lights = new LightService(maps, fog, caches, events, play.transactions(), threads, play.state());
        BooleanSupplier allDone = () -> fog.recalculationsDone() && lights.updatesDone();

        play.order().lock(busy.getId());
        try {
            recalculate(play, fog, first);
            recalculate(play, fog, second);
            recalculate(play, fog, theirs);
            lights.onChanged(new LightChanges.Changed(theirs.getId()));

            await().atMost(Duration.ofSeconds(10)).until(() -> states.findById(theirs.getId()).isPresent()
                    && lights.remembers(theirs.getId()));
            assertThat(states.findById(first.getId())).as("its turn is taken").isEmpty();
        } finally {
            play.order().unlock(busy.getId());
        }
        await().atMost(Duration.ofSeconds(10)).until(allDone::getAsBoolean);
        assertThat(states.findById(first.getId())).isPresent();
        assertThat(states.findById(second.getId())).isPresent();
    }

    /** Asked for on another thread, as this one has the campaign's turn. */
    private void recalculate(TestPlayState play, FogService fog, GameMap map) throws Exception {
        runs.submit(() -> play.readOnly(() -> fog.autoRecalculate(map.getId()))).get(10, TimeUnit.SECONDS);
    }

    private static GameMap map(GameSession session, int sort) {
        GameMap map = new GameMap(session.getId(), "Map " + sort, sort, sort == 0);
        map.setFogEnabled(true);
        map.setAutoRecalculateFog(true);
        map.setDark(true);
        return map;
    }

    private static Token pc(GameMap map) {
        Token pc = new Token(map.getSessionId(), map.getId(), TokenType.PC, "Hero", 700, 700, "#fff", null, null);
        pc.setVisionRadius(10);
        pc.setLight(new Light(4, "#ffeeaa", 0.5, true, true));
        return pc;
    }
}
