package se.eris.rrpg.remoterpg.service;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.util.ReflectionTestUtils;
import se.eris.rrpg.remoterpg.TestTags;
import se.eris.rrpg.remoterpg.config.FogProperties;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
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
import java.util.Collections;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CancellationException;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;
import java.util.concurrent.locks.LockSupport;
import java.util.function.BooleanSupplier;
import java.util.function.Function;
import java.util.function.Supplier;
import java.util.function.UnaryOperator;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.awaitility.Awaitility.await;
import static org.mockito.Mockito.mock;

/** Neither a campaign whose turn is taken nor a map that takes long holds up the fog and the light of the others. */
@Tag(TestTags.SLOW)
@Timeout(60)
class FogThreadsTests {

    private static final RrpgAuthProperties NO_SIGN_IN = new RrpgAuthProperties(false, List.of());

    private static final UUID MINE = UUID.randomUUID();
    private static final UUID THEIRS = UUID.randomUUID();

    private final ExecutorService runs = Executors.newVirtualThreadPerTaskExecutor();
    private final ExecutorService background = named("background");
    private final ExecutorService requests = named("requests");
    private final ExecutorService heavy = named("heavy");
    private final CampaignOrder turns = new CampaignOrder();
    private final FogThreads threads = new FogThreads(runs, background, requests, heavy, turns,
            FogThreads.MOST_ORDINARY, UnaryOperator.identity());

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
                    : threads.inBackground(MINE, false, most, slow, () -> null);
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

    /** Else each who loads the board of a heavy map at the same time would have it worked out again. */
    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void whoAsksForTheSameAtOnceGetsWhatTheFirstWorkedOut(boolean inBackground) throws Exception {
        AtomicReference<String> kept = new AtomicReference<>();
        AtomicInteger times = new AtomicInteger();
        CountDownLatch started = new CountDownLatch(1);
        CountDownLatch end = new CountDownLatch(1);
        Function<Duration, FogThreads.Result<String>> work = _ -> {
            started.countDown();
            waitFor(end);
            kept.set("made " + times.incrementAndGet());
            return new FogThreads.Result<>(kept.get(), true);
        };
        Set<Thread> asking = ConcurrentHashMap.newKeySet();
        List<Future<String>> asked = IntStream.range(0, 5).mapToObj(_ -> runs.submit(() -> {
            asking.add(Thread.currentThread());
            return inBackground ? threads.inBackground(MINE, true, Duration.ofSeconds(1), work, kept::get)
                    : threads.onRequest(MINE, true, Duration.ofSeconds(1), work, kept::get);
        })).toList();
        assertThat(started.await(10, TimeUnit.SECONDS)).isTrue();
        // All of them wait: the first for what is worked out, the others behind it.
        await().until(() -> asking.size() == 5
                && asking.stream().allMatch(one -> one.getState() == Thread.State.WAITING));

        end.countDown();

        for (Future<String> one : asked) {
            assertThat(one.get(10, TimeUnit.SECONDS)).isEqualTo("made 1");
        }
        assertThat(times).hasValue(1);
    }

    /**
     * Six campaigns of one user, and then one of somebody else: with the threads taken by the first two of the six, the
     * other one's gets the first that is free, also as a request in its campaign's turn or as a run.
     */
    @ParameterizedTest
    @ValueSource(strings = {"request", "in turn", "run"})
    void theCampaignsOfOneUserShareWhatOneUserHasOfTheThreads(String kind) throws Exception {
        UUID user = UUID.randomUUID();
        FogThreads shared = new FogThreads(runs, background, requests, heavy, turns, FogThreads.MOST_ORDINARY,
                campaign -> campaign.equals(THEIRS) ? THEIRS : user);
        List<String> done = Collections.synchronizedList(new ArrayList<>());
        Semaphore go = new Semaphore(0);
        CountDownLatch bothTaken = new CountDownLatch(FogProperties.DEFAULTS.threads());
        List<Future<?>> all = new ArrayList<>();
        for (int i = 0; i < 6; i++) {
            UUID campaign = UUID.randomUUID();
            all.add(runs.submit(() -> shared.onRequest(campaign, true, () -> {
                bothTaken.countDown();
                go.acquireUninterruptibly();
                done.add("mine");
                return true;
            })));
        }
        assertThat(bothTaken.await(10, TimeUnit.SECONDS)).isTrue();
        SharedPlaces<?> free = places(shared, "heavy");
        await().until(() -> free.waiting() == 4);
        Supplier<Boolean> theirs = () -> done.add("theirs");
        all.add(runs.submit(() -> {
            switch (kind) {
                case "request" -> shared.onRequest(THEIRS, true, theirs);
                case "in turn" -> shared.onRequestInTurn(THEIRS, true, true, Duration.ofSeconds(1),
                        _ -> new FogThreads.Result<>(theirs.get(), true));
                default -> shared.inTurn(THEIRS, isHeavy -> isHeavy && theirs.get());
            }
        }));
        await().until(() -> free.waiting() == 5);

        go.release();
        await().until(() -> done.size() >= 2);

        assertThat(done).startsWith("mine", "theirs");
        go.release(5);
        for (Future<?> one : all) {
            one.get(10, TimeUnit.SECONDS);
        }
    }

    private static SharedPlaces<?> places(FogThreads of, String kind) {
        Object places = Objects.requireNonNull(ReflectionTestUtils.getField(of, kind));
        return Objects.requireNonNull((SharedPlaces<?>) ReflectionTestUtils.getField(places, "free"));
    }

    /** So that the campaign's commands, which wait for such a one, are not behind the time its players' loads had. */
    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void whatWaitsWithTheTurnIsCountedOnItsOwn(boolean isRun) throws Exception {
        SharedPlaces<?> free = places(threads, isRun ? "background" : "requests");
        CountDownLatch end = new CountDownLatch(1);
        CountDownLatch started = new CountDownLatch(1);
        List<Future<?>> all = new ArrayList<>();
        turns.lock(MINE);
        try {
            if (isRun) {
                // It has had a place, given it back as the turn did not come, and waits for the turn.
                AtomicReference<Thread> run = new AtomicReference<>();
                all.add(runs.submit(() -> {
                    run.set(Thread.currentThread());
                    threads.inTurn(MINE, _ -> waitFor(end));
                }));
                // With a place it waits for the turn for a moment only (TIMED_WAITING); this wait has no limit.
                await().until(() -> run.get() != null && run.get().getState() == Thread.State.WAITING);
                assertThat(free.accounts()).isZero();
            }
            Supplier<Boolean> load = () -> {
                started.countDown();
                return waitFor(end);
            };
            all.add(runs.submit(() -> isRun ? threads.inBackground(MINE, false, load)
                    : threads.onRequest(MINE, false, load)));
            assertThat(started.await(10, TimeUnit.SECONDS)).isTrue();
            assertThat(free.accounts()).isEqualTo(1);
        } finally {
            turns.unlock(MINE);
        }
        if (!isRun) {
            all.add(runs.submit(() -> threads.onRequestInTurn(MINE, false, true, Duration.ofSeconds(1),
                    _ -> new FogThreads.Result<>(waitFor(end), true))));
        }
        await().until(() -> free.accounts() == 2);
        end.countDown();
        for (Future<?> one : all) {
            one.get(10, TimeUnit.SECONDS);
        }
    }

    /** Whose time it is: the owner's, for all their campaigns, and the campaign's own when nobody owns it. */
    @Test
    void theTimeOfACampaignIsItsOwners() throws Exception {
        TestPlayState play = new TestPlayState();
        UUID owner = UUID.randomUUID();
        List<UUID> campaigns = new ArrayList<>();
        for (int i = 0; i < 3; i++) {
            GameSession session = new GameSession("Campaign " + i, "JOIN" + i);
            session.setOwnerUserId(i < 2 ? owner : null);
            play.campaign(session.getId(), session);
            campaigns.add(session.getId());
        }
        FogThreads real = new FogThreads(runs, background, runs, heavy, play.order(), play.state(), NO_SIGN_IN, FogProperties.DEFAULTS);
        SharedPlaces<?> free = places(real, "requests");
        CountDownLatch end = new CountDownLatch(1);
        CountDownLatch ownersStarted = new CountDownLatch(2);
        List<Future<Boolean>> all = new ArrayList<>();
        for (UUID campaign : campaigns.subList(0, 2)) {
            all.add(runs.submit(() -> real.onRequest(campaign, false, () -> {
                ownersStarted.countDown();
                return waitFor(end);
            })));
        }
        assertThat(ownersStarted.await(10, TimeUnit.SECONDS)).isTrue();
        assertThat(free.accounts()).as("two campaigns of one owner").isEqualTo(1);

        all.add(runs.submit(() -> real.onRequest(campaigns.getLast(), false, () -> waitFor(end))));
        await().until(() -> free.accounts() == 2);

        end.countDown();
        for (Future<Boolean> one : all) {
            assertThat(one.get(10, TimeUnit.SECONDS)).isTrue();
        }
    }

    /** Where people sign in, the campaigns whose owners left count together, as if they were one user's. */
    @Test
    void theCampaignsWithoutAnOwnerShareWhereThePeopleSignIn() throws Exception {
        TestPlayState play = new TestPlayState();
        List<UUID> campaigns = new ArrayList<>();
        for (int i = 0; i < 2; i++) {
            GameSession session = new GameSession("Campaign " + i, "JOIN" + i);
            play.campaign(session.getId(), session);
            campaigns.add(session.getId());
        }
        FogThreads real = new FogThreads(runs, background, runs, heavy, play.order(), play.state(),
                new RrpgAuthProperties(true, List.of()), FogProperties.DEFAULTS);
        CountDownLatch end = new CountDownLatch(1);
        CountDownLatch started = new CountDownLatch(2);
        List<Future<Boolean>> all = campaigns.stream().map(campaign -> runs.submit(() ->
                real.onRequest(campaign, false, () -> {
                    started.countDown();
                    return waitFor(end);
                }))).toList();
        assertThat(started.await(10, TimeUnit.SECONDS)).isTrue();

        assertThat(places(real, "requests").accounts()).isEqualTo(1);

        end.countDown();
        for (Future<Boolean> one : all) {
            assertThat(one.get(10, TimeUnit.SECONDS)).isTrue();
        }
    }

    /**
     * Who pays is told before the wait behind the campaign's other work: one deleted meanwhile is still its owner's.
     */
    @Test
    void whoPaysIsToldBeforeTheWait() throws Exception {
        UUID owner = UUID.randomUUID();
        AtomicReference<UUID> payer = new AtomicReference<>(owner);
        CountDownLatch asked = new CountDownLatch(2);
        FogThreads shared = new FogThreads(runs, background, runs, heavy, turns, FogThreads.MOST_ORDINARY, _ -> {
            UUID pays = payer.get();
            asked.countDown();
            return pays;
        });
        CountDownLatch end = new CountDownLatch(1);
        CountDownLatch started = new CountDownLatch(1);
        Future<Boolean> first = runs.submit(() -> shared.onRequest(MINE, false, () -> {
            started.countDown();
            return waitFor(end);
        }));
        assertThat(started.await(10, TimeUnit.SECONDS)).isTrue();
        Future<Integer> behind = runs.submit(() ->
                shared.onRequest(MINE, false, () -> places(shared, "requests").accounts()));

        assertThat(asked.await(10, TimeUnit.SECONDS)).as("asked while the first is still at work").isTrue();
        payer.set(MINE);
        end.countDown();

        assertThat(first.get(10, TimeUnit.SECONDS)).isTrue();
        assertThat(behind.get(10, TimeUnit.SECONDS)).isEqualTo(1);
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
        CountDownLatch started = new CountDownLatch(FogProperties.DEFAULTS.threads());
        for (int i = 0; i < FogProperties.DEFAULTS.threads(); i++) {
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
                    return Objects.requireNonNull(threads.onRequestInTurn(MINE, true, true, Duration.ofSeconds(1),
                            _ -> new FogThreads.Result<>("seen", true))).value();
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
        CountDownLatch started = new CountDownLatch(FogProperties.DEFAULTS.threads());
        List<Future<Boolean>> loads = new ArrayList<>();
        for (int i = 0; i < FogProperties.DEFAULTS.threads(); i++) {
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
        for (int i = 0; i <= FogProperties.DEFAULTS.threads(); i++) { // one more than there are places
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
        FogThreads threads = new FogThreads(runs, background, requests, heavy, play.order(), play.state(), NO_SIGN_IN, FogProperties.DEFAULTS);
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

    /** Takes every place for heavy maps until {@code end}. */
    private List<Future<?>> takeHeavy(CountDownLatch end) throws Exception {
        CountDownLatch started = new CountDownLatch(FogProperties.DEFAULTS.threads());
        List<Future<?>> taken = new ArrayList<>();
        for (int i = 0; i < FogProperties.DEFAULTS.threads(); i++) {
            taken.add(runs.submit(() -> threads.inBackground(UUID.randomUUID(), true, () -> {
                started.countDown();
                return waitFor(end);
            })));
        }
        assertThat(started.await(10, TimeUnit.SECONDS)).isTrue();
        return taken;
    }

    /** With every place taken and a long line for the turn, a run has it for a second at most, however often it tries. */
    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void aTableDoesNotStandStillWhileItsFogWaitsForAPlace(boolean isHeavy) throws Exception {
        AtomicBoolean over = new AtomicBoolean();
        AtomicLong longest = new AtomicLong();
        List<Future<?>> all = new ArrayList<>();
        for (int i = 0; i < FogProperties.DEFAULTS.threads(); i++) { // free now and then, but always wanted by many
            for (int j = 0; j < 4; j++) {
                UUID somebody = UUID.randomUUID();
                all.add(runs.submit(() -> {
                    while (!over.get()) {
                        threads.inBackground(somebody, isHeavy, () -> {
                            LockSupport.parkNanos(1_200_000_000);
                            return true;
                        });
                    }
                }));
            }
        }
        for (int i = 0; i < 40; i++) {
            all.add(runs.submit(() -> {
                while (!over.get()) {
                    long asked = System.nanoTime();
                    turns.lock(MINE);
                    try {
                        longest.accumulateAndGet(System.nanoTime() - asked, Math::max);
                        LockSupport.parkNanos(10_000_000);
                    } finally {
                        turns.unlock(MINE);
                    }
                }
            }));
        }
        try {
            await().until(() -> !freeNow(MINE));
            Future<?> run = runs.submit(() -> threads.inTurn(MINE, hasHeavy -> hasHeavy == isHeavy));
            run.get(40, TimeUnit.SECONDS);
        } finally {
            over.set(true);
        }
        for (Future<?> one : all) {
            one.get(30, TimeUnit.SECONDS);
        }
        // The line itself is 0.4 s
        assertThat(Duration.ofNanos(longest.get())).isLessThan(FogThreads.MOST_WITH_THE_TURN.plusMillis(1000));
    }

    /** A request that has the turn gives up when no place comes. */
    @Test
    void aRequestThatHasTheTurnGivesUpWhenNoPlaceComes() throws Exception {
        CountDownLatch end = new CountDownLatch(1);
        List<Future<?>> taken = takeHeavy(end);
        try {
            assertThat(runs.submit(() -> threads.onRequestInTurn(MINE, true, true, Duration.ofSeconds(1),
                    _ -> new FogThreads.Result<>("seen", true))).get(5, TimeUnit.SECONDS)).isNull();
        } finally {
            end.countDown();
        }
        for (Future<?> one : taken) {
            one.get(10, TimeUnit.SECONDS);
        }
    }

    /** Nor can it be worked out later: then the request waits for as long as another's heavy map takes. */
    @Test
    void aRequestThatCannotBeDoneLaterWaitsLonger() throws Exception {
        CountDownLatch end = new CountDownLatch(1);
        List<Future<?>> taken = takeHeavy(end);
        Future<FogThreads.Result<String>> request = runs.submit(() -> threads.onRequestInTurn(MINE, true, false,
                Duration.ofSeconds(1), _ -> new FogThreads.Result<>("seen", true)));
        LockSupport.parkNanos(FogThreads.MOST_WITH_THE_TURN.plusMillis(300).toNanos());
        end.countDown();

        assertThat(request.get(5, TimeUnit.SECONDS)).isEqualTo(new FogThreads.Result<>("seen", true));
        for (Future<?> one : taken) {
            one.get(10, TimeUnit.SECONDS);
        }
    }

    /**
     * Somebody with two campaigns whose turns are taken for long keeps one place at most from the others meanwhile: one
     * of the two runs waits for its turn for seconds, and the other for a moment. Somebody else's waits as long.
     */
    @Test
    void onlyOneRunOfAnOwnerWaitsLongForItsTurnWithAPlace() throws Exception {
        UUID owner = UUID.randomUUID();
        UUID somebody = UUID.randomUUID();
        List<UUID> busy = List.of(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID());
        busy.forEach(turns::lock);
        Future<Boolean> first;
        try {
            first = runs.submit(() -> threads.turnWithin(busy.get(0), owner, Duration.ofSeconds(20)));
            pause();
            assertThat(runs.submit(() -> threads.turnWithin(busy.get(1), owner, Duration.ofSeconds(20)))
                    .get(5, TimeUnit.SECONDS)).isFalse();
            Future<Boolean> theirs = runs.submit(
                    () -> threads.turnWithin(busy.get(2), somebody, Duration.ofSeconds(20)));
            LockSupport.parkNanos(300_000_000);
            assertThat(first.isDone()).isFalse();
            assertThat(theirs.isDone()).isFalse();
        } finally {
            busy.forEach(turns::unlock);
        }
        // Once the first has waited, another may
        assertThat(first.get(5, TimeUnit.SECONDS)).isTrue();
        turns.lock(MINE);
        Future<Boolean> next;
        try {
            next = runs.submit(() -> threads.turnWithin(MINE, owner, Duration.ofSeconds(20)));
            LockSupport.parkNanos(300_000_000);
            assertThat(next.isDone()).isFalse();
        } finally {
            turns.unlock(MINE);
        }
        assertThat(next.get(5, TimeUnit.SECONDS)).isTrue();
    }

    /** Campaigns without an owner are not one owner's in this: whoever plays in one does not keep the others short. */
    @Test
    void theRunsOfCampaignsWithoutAnOwnerEachWaitLongForTheirTurn() throws Exception {
        List<UUID> busy = List.of(UUID.randomUUID(), UUID.randomUUID());
        busy.forEach(turns::lock);
        List<Future<Boolean>> waiting;
        try {
            waiting = busy.stream().map(campaign -> runs.submit(
                    () -> threads.turnWithin(campaign, FogThreads.NOBODY, Duration.ofSeconds(20)))).toList();
            LockSupport.parkNanos(400_000_000);
            assertThat(waiting).noneMatch(Future::isDone);
        } finally {
            busy.forEach(turns::unlock);
        }
        for (Future<Boolean> one : waiting) {
            assertThat(one.get(5, TimeUnit.SECONDS)).isTrue();
        }
    }

    /** As many campaigns are worked out at the same time as the server is told, each at their own table. */
    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void asManyAreWorkedOutAtOnceAsTheServerIsTold(boolean isHeavy) throws Exception {
        int told = 4;
        FogThreads many = new FogThreads(runs, runs, runs, runs, turns, FogThreads.MOST_ORDINARY,
                UnaryOperator.identity(), Duration.ofSeconds(30), new FogProperties(told, null));
        AtomicInteger atOnce = new AtomicInteger();
        CountDownLatch end = new CountDownLatch(1);
        List<Future<?>> all = new ArrayList<>();
        try {
            for (int i = 0; i < told + 2; i++) {
                UUID campaign = UUID.randomUUID();
                all.add(runs.submit(() -> many.inBackground(campaign, isHeavy, () -> {
                    atOnce.incrementAndGet();
                    try {
                        return end.await(10, TimeUnit.SECONDS);
                    } catch (InterruptedException e) {
                        throw new IllegalStateException(e);
                    }
                })));
            }
            await().pollDelay(Duration.ofMillis(200)).atMost(Duration.ofSeconds(10)).until(() -> atOnce.get() >= told);
            assertThat(atOnce).hasValue(told);
        } finally {
            end.countDown();
        }
        for (Future<?> one : all) {
            one.get(10, TimeUnit.SECONDS);
        }
    }

    /** It is logged that the fog of a campaign is late, once for a run, as its table sees the old one meanwhile. */
    @Test
    void aRunThatTriesForLongIsLogged() throws Exception {
        FogThreads threads = new FogThreads(runs, background, requests, heavy, turns, FogThreads.MOST_ORDINARY,
                UnaryOperator.identity(), Duration.ofMillis(1), FogProperties.DEFAULTS);
        Logger logger = (Logger) LoggerFactory.getLogger(FogThreads.class);
        ListAppender<ILoggingEvent> logged = new ListAppender<>();
        logged.list = new CopyOnWriteArrayList<>();
        logged.start();
        logger.addAppender(logged);
        CountDownLatch end = new CountDownLatch(1);
        try {
            List<Future<?>> taken = new ArrayList<>();
            Future<?> run;
            turns.lock(MINE);
            try {
                run = runs.submit(() -> threads.inTurn(MINE, _ -> true));
                LockSupport.parkNanos(400_000_000); // it has given its place up, and waits for the turn
                for (int i = 0; i < FogProperties.DEFAULTS.threads(); i++) {
                    CountDownLatch started = new CountDownLatch(1);
                    taken.add(runs.submit(() -> threads.inBackground(UUID.randomUUID(), false, () -> {
                        started.countDown();
                        return waitFor(end);
                    })));
                    assertThat(started.await(10, TimeUnit.SECONDS)).isTrue();
                }
            } finally {
                turns.unlock(MINE);
            }
            await().until(() -> !logged.list.isEmpty());
            end.countDown();
            run.get(10, TimeUnit.SECONDS);
            for (Future<?> one : taken) {
                one.get(10, TimeUnit.SECONDS);
            }
        } finally {
            end.countDown();
            logger.detachAppender(logged);
        }
        assertThat(logged.list).singleElement().satisfies(line -> {
            assertThat(line.getLevel()).isEqualTo(Level.WARN);
            assertThat(line.getFormattedMessage()).contains(MINE.toString());
        });
    }

    /**
     * A run that gets a place while somebody has the turn for longer than it waits, and the turn once somebody else has
     * the place, gives the turn back each time, the third too.
     */
    @Test
    void aRunThatHasTheTurnGivesItBackWhenNoPlaceComes() throws Exception {
        CountDownLatch end = new CountDownLatch(1);
        CountDownLatch endOfOne = new CountDownLatch(1);
        List<Future<?>> taken = new ArrayList<>(List.of(takeOne(end), takeOne(endOfOne)));
        Future<?> run = runs.submit(() -> threads.inTurn(MINE, _ -> true));
        try {
            for (int tries = 0; tries < 3; tries++) {
                pause(); // the run waits for a place, without the turn
                turns.lock(MINE);
                try {
                    endOfOne.countDown();
                    pause(); // the run has the place
                    endOfOne = new CountDownLatch(1);
                    taken.add(takeOne(endOfOne)); // once the run has given it up, to wait for the turn
                    pause();
                } finally {
                    turns.unlock(MINE);
                }
                assertThat(turns.tryLock(MINE, FogThreads.MOST_WITH_THE_TURN.plusSeconds(1)))
                        .as("the turn, for a command, at try %d", tries + 1).isTrue();
                turns.unlock(MINE);
                assertThat(run.isDone()).isFalse();
            }
        } finally {
            end.countDown();
            endOfOne.countDown();
        }
        run.get(10, TimeUnit.SECONDS);
        for (Future<?> one : taken) {
            one.get(10, TimeUnit.SECONDS);
        }
    }

    /** Has somebody take a place for the background until {@code end}, once there is one. */
    private Future<?> takeOne(CountDownLatch end) throws Exception {
        CountDownLatch started = new CountDownLatch(1);
        Future<?> taken = runs.submit(() -> threads.inBackground(UUID.randomUUID(), false, () -> {
            started.countDown();
            return waitFor(end);
        }));
        assertThat(started.await(10, TimeUnit.SECONDS)).isTrue();
        return taken;
    }

    /** Long enough for another thread to come to where it waits. */
    private static void pause() {
        LockSupport.parkNanos(60_000_000);
    }

    /** A campaign with a map whose fog the GM works out, on these threads. */
    private final class Table {

        private final TestPlayState play = new TestPlayState();
        private final GameSession session = new GameSession("Table", "TABLE");
        private final GameMap map = map(session, 0);
        private final ApplicationEventPublisher events = mock(ApplicationEventPublisher.class);
        private final GameMapRepository maps = new GameMapRepository(play.state(), mock(JdbcTemplate.class));
        private final FogStateRepository states = new FogStateRepository(play.state());
        /** Counts what the threads for heavy maps are given. */
        private final AtomicInteger counted = new AtomicInteger();
        private final FogThreads threads = new FogThreads(runs, background, requests, work -> {
            counted.incrementAndGet();
            heavy.execute(work);
        }, play.order(), play.state(), NO_SIGN_IN, FogProperties.DEFAULTS);
        private final FogService fog;

        private Table(Duration mostSeeing, Duration longestStop) {
            this(mostSeeing, longestStop, 1);
        }

        private Table(Duration mostSeeing, Duration longestStop, int pcs) {
            map.setDark(false);
            map.setAutoRecalculateFog(false);
            List<Object> things = new ArrayList<>(List.of(session, map));
            for (int i = 0; i < pcs; i++) {
                things.add(pc(map));
            }
            play.campaign(session.getId(), things.toArray());
            BoardCaches caches = new BoardCaches(new TokenCache(play.state()), new WallCache(play.state()),
                    new ObjectCache(play.state()), new StrokeCache(play.state()), new NoteCache(play.state()),
                    new FloorCache(play.state()));
            fog = new FogService(maps, states, events, play.transactions(), threads, caches, play.state(),
                    new LightChanges(events), new UndoStash(Duration.ofMinutes(30), 50, Clock.systemUTC()), mostSeeing,
                    longestStop);
        }

        private int inView() {
            return fog.context(map.getId()).visible().cardinality();
        }

        /** Takes every place for requests, and for the background, as others do. */
        private CountDownLatch takeAll() {
            CountDownLatch end = new CountDownLatch(1);
            AtomicInteger started = new AtomicInteger();
            for (int i = 0; i < FogProperties.DEFAULTS.requestThreads() + FogProperties.DEFAULTS.threads(); i++) {
                boolean ofRequests = i < FogProperties.DEFAULTS.requestThreads();
                runs.submit(() -> {
                    Supplier<Boolean> work = () -> waitFor(end);
                    started.incrementAndGet();
                    return ofRequests ? threads.onRequest(UUID.randomUUID(), false, work)
                            : threads.inBackground(UUID.randomUUID(), false, work);
                });
            }
            await().pollDelay(Duration.ofMillis(200))
                    .until(() -> started.get() == FogProperties.DEFAULTS.requestThreads() + FogProperties.DEFAULTS.threads());
            return end;
        }
    }

    /**
     * The GM's request ends without a thread for it, and the automatic run does it. Until then the players see what they
     * saw, or nothing when the change may have hidden that.
     */
    @Test
    void whatNoThreadIsFreeForIsWorkedOutAfterTheRequest() throws Exception {
        Table table = new Table(Duration.ofSeconds(2), Duration.ofSeconds(8));
        UUID id = table.map.getId();
        table.play.inTransaction(() -> table.maps.findById(id).orElseThrow().setAutoRecalculateFog(true));
        table.play.inTransaction(() -> table.fog.recalculateNow(id));
        int seen = table.inView();
        assertThat(seen).isPositive();

        CountDownLatch end = table.takeAll();
        table.play.inTransaction(() -> table.fog.recalculateNow(id));
        assertThat(table.inView()).isEqualTo(seen);
        table.play.inTransaction(() -> table.fog.onSettingsChanged(table.maps.findById(id).orElseThrow(),
                table.fog.lockedContext(id), false, false));
        assertThat(table.inView()).as("what they saw may be hidden").isZero();
        assertThat(table.fog.context(id).explored().cardinality()).isEqualTo(seen);
        table.play.inTransaction(() -> table.fog.resetExploration(id));
        assertThat(table.fog.context(id).explored().cardinality()).as("started over").isZero();
        assertThat(table.fog.recalculationsDone()).isFalse();

        end.countDown();
        await().atMost(Duration.ofSeconds(10)).until(table.fog::recalculationsDone);
        assertThat(table.inView()).isEqualTo(seen);
    }

    /** A GM who has turned the automatic fog off, or not on, shows the players nothing later than when they ask. */
    @Test
    void nothingIsWorkedOutLaterOnAMapTheGmRecalculates() throws Exception {
        Table table = new Table(Duration.ofSeconds(2), Duration.ofSeconds(8));
        UUID id = table.map.getId();
        CountDownLatch end = table.takeAll();

        assertThatThrownBy(() -> table.play.inTransaction(() -> table.fog.recalculateNow(id)))
                .hasMessageContaining("try again in a moment");
        assertThat(table.fog.recalculationsDone()).isTrue();

        table.play.inTransaction(() -> table.maps.findById(id).orElseThrow().setAutoRecalculateFog(true));
        table.play.inTransaction(() -> table.fog.recalculateNow(id));
        assertThat(table.fog.recalculationsDone()).isFalse();
        table.play.inTransaction(() -> table.maps.findById(id).orElseThrow().setAutoRecalculateFog(false));
        end.countDown();
        await().atMost(Duration.ofSeconds(10)).until(table.fog::recalculationsDone);
        assertThat(table.inView()).isZero();
        assertThat(table.fog.context(id).explored().cardinality()).isZero();
    }

    /** What the time was not enough for is worked out again by itself, a few times in all and not for each change. */
    @Test
    void whatTheTimeWasNotEnoughForIsWorkedOutAgainAFewTimes() {
        Table table = new Table(Duration.ofNanos(1), Duration.ofSeconds(8), 151); // so many PCs make a map heavy
        UUID id = table.map.getId();
        AtomicInteger calculated = table.counted;
        table.play.inTransaction(() -> table.fog.recalculateNow(id));
        assertThat(table.fog.recalculationsDone()).as("not on a map the GM recalculates").isTrue();
        assertThat(calculated).hasValue(1);
        assertThat(table.fog.cutShort()).isZero();

        table.play.inTransaction(() -> table.maps.findById(id).orElseThrow().setAutoRecalculateFog(true));
        for (int i = 0; i < 3; i++) {
            table.play.inTransaction(() -> table.fog.autoRecalculate(id));
            await().atMost(Duration.ofSeconds(20)).until(table.fog::recalculationsDone);
        }
        assertThat(calculated).hasValue(1 + 3 + FogService.MOST_AGAIN);
        assertThat(table.fog.cutShort()).isEqualTo(1);

        table.play.inTransaction(() -> table.maps.findById(id).orElseThrow().setAutoRecalculateFog(false));
        table.play.inTransaction(() -> table.fog.recalculateNow(id));
        assertThat(table.fog.cutShort()).as("once the GM recalculates it").isZero();
        table.play.inTransaction(() -> table.maps.findById(id).orElseThrow().setAutoRecalculateFog(true));
        table.play.inTransaction(() -> table.fog.autoRecalculate(id));
        await().atMost(Duration.ofSeconds(20)).until(table.fog::recalculationsDone);
        assertThat(table.fog.cutShort()).isEqualTo(1);

        table.fog.forget(List.of(id));
        assertThat(table.fog.cutShort()).as("once the map is gone").isZero();
    }

    /** A stop waits for the fog under way, and says which maps' was not worked out. */
    @Test
    void aStopSaysWhichMapsFogWasNotWorkedOut() {
        Table table = new Table(Duration.ofSeconds(2), Duration.ofMillis(100));
        UUID id = table.map.getId();
        Logger logger = (Logger) LoggerFactory.getLogger(FogService.class);
        ListAppender<ILoggingEvent> logged = new ListAppender<>();
        logged.start();
        logger.addAppender(logged);
        try {
            table.fog.stop();
            assertThat(logged.list).isEmpty();
            table.play.inTransaction(() -> table.maps.findById(id).orElseThrow().setAutoRecalculateFog(true));
            CountDownLatch end = table.takeAll();
            table.play.inTransaction(() -> table.fog.recalculateNow(id));
            table.fog.stop();
            assertThat(logged.list).singleElement().satisfies(line -> {
                assertThat(line.getLevel()).isEqualTo(Level.WARN);
                assertThat(line.getFormattedMessage()).contains(id.toString());
            });
            end.countDown();
            await().atMost(Duration.ofSeconds(10)).until(table.fog::recalculationsDone);
        } finally {
            logger.detachAppender(logged);
        }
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
