package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.util.ReflectionTestUtils;
import se.eris.rrpg.remoterpg.config.FogProperties;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.GridShape;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.GlowDto;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.fog.FogGrid;
import se.eris.rrpg.remoterpg.fog.SeenWalls;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;
import se.eris.rrpg.remoterpg.store.CampaignRows;
import se.eris.rrpg.remoterpg.store.TestPlayState;

import java.lang.ref.SoftReference;
import java.time.Duration;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executor;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.UnaryOperator;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Where the lights of a dark map shine is worked out once per committed state of its campaign, so the board as each
 * participant enters or loads it again reuses it; a change worked out anew.
 */
class LightViewTests {

    private static final RrpgAuthProperties NO_SIGN_IN = new RrpgAuthProperties(false, List.of());

    private final GameSession session = new GameSession("Campaign", "JOIN");
    private final UUID campaign = session.getId();
    private final GameMap cave = new GameMap(campaign, "Cave", 0, true);
    private final GameMap field = new GameMap(campaign, "Field", 1, true);
    private final MapObject lamp = new MapObject(campaign, cave.getId(), "Lamp", null, 700, 700, 1, 1, 1);
    private final TestPlayState play = new TestPlayState();
    private final MapObjectRepository objects = new MapObjectRepository(play.state());
    private final BoardCaches caches;
    private final LightService lights;

    LightViewTests() {
        cave.setDark(true);
        lamp.setLight(new Light(4, "#ffeeaa", 0.5, true, true));
        play.campaign(campaign, session, cave, field, lamp);
        caches = new BoardCaches(new TokenCache(play.state()), new WallCache(play.state()),
                new ObjectCache(play.state()), new StrokeCache(play.state()), new NoteCache(play.state()),
                new FloorCache(play.state()));
        lights = new LightService(new GameMapRepository(play.state(), mock(JdbcTemplate.class)),
                mock(FogService.class), caches, mock(ApplicationEventPublisher.class), play.transactions(),
                new FogThreads(Runnable::run, Runnable::run, Runnable::run, Runnable::run, play.order(), play.state(),
                        NO_SIGN_IN, FogProperties.DEFAULTS),
                play.state());
    }

    @Test
    void theLightIsWorkedOutOncePerCommittedState_andAgainOnceItChanges() {
        LightService.Shone first = lights.shone(cave);
        assertThat(first.lit()).singleElement().satisfies(s -> assertThat(s.lamp().x()).isEqualTo(700));
        assertThat(lights.shone(cave)).as("the second board").isSameAs(first);
        assertThat(lights.glows(cave, FogContext.disabled())).hasSize(1);

        play.inTransaction(() -> {
            MapObject moved = objects.findById(lamp.getId()).orElseThrow();
            moved.setX(840);
            objects.save(moved);
            // As the transaction has it, not kept with the campaign's state
            assertThat(lights.shone(cave).lit().getFirst().lamp().x()).isEqualTo(840);
            assertThat(lights.shone(cave)).isNotSameAs(first);
        });

        LightService.Shone after = lights.shone(cave);
        assertThat(after).isNotSameAs(first);
        assertThat(after.lit().getFirst().lamp().x()).isEqualTo(840);
        assertThat(lights.shone(cave)).isSameAs(after);
    }

    /** Here it is given no time at all as that of an ordinary map. */
    @Test
    void lightThatTakesLongIsBegunAgainAsThatOfAHeavyMap() {
        LightService slow = new LightService(new GameMapRepository(play.state(), mock(JdbcTemplate.class)),
                mock(FogService.class), caches, mock(ApplicationEventPublisher.class), play.transactions(),
                new FogThreads(Runnable::run, Runnable::run, Runnable::run, Runnable::run, play.order(),
                        Duration.ofNanos(1), UnaryOperator.identity()), play.state());

        assertThat(slow.shone(cave).cells()).singleElement()
                .satisfies(cells -> assertThat(cells.bits().isEmpty()).isFalse());
        assertThat(slow.glows(cave, FogContext.disabled())).hasSize(1);
    }

    /** Whoever asked first has what there was time for, and it is worked out further by itself, a few times in all. */
    @Test
    void lightThatTheTimeWasNotEnoughForIsWorkedOutFurther() {
        AtomicInteger tasks = new AtomicInteger();
        FogService fog = mock(FogService.class);
        when(fog.context(any())).thenReturn(FogContext.disabled());
        GameMapRepository maps = new GameMapRepository(play.state(), mock(JdbcTemplate.class));
        LightService slow = new LightService(maps, fog,
                caches, mock(ApplicationEventPublisher.class), play.transactions(),
                new FogThreads(Runnable::run, Runnable::run, Runnable::run, work -> {
                    tasks.incrementAndGet();
                    work.run();
                }, play.order(), Duration.ofNanos(1), UnaryOperator.identity()), play.state(), Duration.ofNanos(2));

        assertThat(slow.shone(cave).whole()).isFalse();
        assertThat(tasks).as("the one asked for, and those after it").hasValue(1 + 1 + LightService.MOST_AGAIN);

        slow.shone(cave);
        slow.onChanged(new LightChanges.Changed(cave.getId()));
        assertThat(tasks).as("no more until something changes").hasValue(1 + 1 + LightService.MOST_AGAIN);

        play.inTransaction(() -> maps.findById(cave.getId()).orElseThrow().setDark(false));
        slow.onChanged(new LightChanges.Changed(cave.getId()));
        play.inTransaction(() -> maps.findById(cave.getId()).orElseThrow().setDark(true));
        slow.onChanged(new LightChanges.Changed(cave.getId()));
        assertThat(tasks).as("once more, not as often again, as it is dark again")
                .hasValue(1 + 1 + LightService.MOST_AGAIN + 1);

        slow.forget(List.of(cave.getId()));
        verify(fog).forget(List.of(cave.getId()));
    }

    /** The first of them has the one place for its campaign until what it worked out is kept. */
    @Test
    void thoseWhoLoadTheBoardAtOnceHaveItsLightWorkedOutOnce() throws Exception {
        AtomicInteger tasks = new AtomicInteger();
        CountDownLatch go = new CountDownLatch(1);
        try (ExecutorService loads = Executors.newVirtualThreadPerTaskExecutor();
             ExecutorService pool = Executors.newFixedThreadPool(4)) {
            Executor counting = work -> pool.execute(() -> {
                tasks.incrementAndGet();
                try {
                    go.await();
                } catch (InterruptedException _) {
                    Thread.currentThread().interrupt();
                }
                work.run();
            });
            LightService light = new LightService(new GameMapRepository(play.state(), mock(JdbcTemplate.class)),
                    mock(FogService.class), caches, mock(ApplicationEventPublisher.class), play.transactions(),
                    new FogThreads(loads, counting, counting, counting, play.order(), play.state(), NO_SIGN_IN, FogProperties.DEFAULTS),
                            play.state());
            Set<Thread> asking = ConcurrentHashMap.newKeySet();
            List<Future<LightService.Shone>> all = IntStream.range(0, 8).mapToObj(_ -> loads.submit(() -> {
                asking.add(Thread.currentThread());
                return light.shone(cave);
            })).toList();
            // The first waits for what is worked out, and the others behind it.
            await().until(() -> tasks.get() == 1 && asking.size() == 8
                    && asking.stream().allMatch(one -> one.getState() == Thread.State.WAITING));
            go.countDown();

            LightService.Shone first = all.getFirst().get(10, TimeUnit.SECONDS);
            for (Future<LightService.Shone> one : all) {
                assertThat(one.get(10, TimeUnit.SECONDS)).isSameAs(first);
            }
        }
        assertThat(tasks).hasValue(1);
    }

    /** The kept light is the first to go when the memory runs short; here it is let go of by hand. */
    @Test
    void lightThatWasLetGoOfIsWorkedOutAgain() {
        LightService.Shone first = lights.shone(cave);
        CampaignRows rows = play.state().committed(campaign);
        Object kept = rows.view(new LightService.ShoneView(cave.getId()), () -> {
            throw new AssertionError("Nothing kept");
        });
        SoftReference<?> made = (SoftReference<?>) ReflectionTestUtils.getField(kept, "made");
        assertThat(made).isNotNull();
        assertThat(made.get()).isSameAs(first);

        made.clear();

        LightService.Shone again = lights.shone(cave);
        assertThat(again).isNotSameAs(first).isEqualTo(first);
        assertThat(lights.shone(cave)).isSameAs(again);
    }

    /** All of the board is explored and in view. */
    private static FogContext fog(FogGrid board, int size) {
        board.addPolygon(new double[]{0, 0, size, 0, size, size, 0, size}, 700, 700, 50_000);
        return new FogContext(true, board, board, null, SeenWalls.none(), GridShape.SQUARES);
    }

    /**
     * The GM makes a very large board, whose cells are larger, small while a player loads it: the light is that of the
     * large one still, and the fog the small one's. The wall runs just past the middle of the large cells there.
     */
    @Test
    void lightOnABoardOfAnotherSizeThanTheFogsShinesNotPastAWall() {
        GameSession session = new GameSession("Large", "LARGE");
        GameMap large = new GameMap(session.getId(), "Large", 0, true);
        large.setDark(true);
        large.setWorldWidth(14_000);
        large.setWorldHeight(14_000);
        FogGrid coarse = FogGrid.empty(0, 0, 14_000, 14_000);
        assertThat(coarse.cell()).isGreaterThan(40);
        double wall = coarse.middleOf(800, 700)[0] + 1;
        MapObject torch = new MapObject(session.getId(), large.getId(), "Torch", null, 700, 700, 1, 1, 1);
        torch.setLight(new Light(4, "#ffeeaa", 0.5, true, true));
        play.campaign(session.getId(), session, large, torch,
                new Wall(session.getId(), large.getId(), wall, 0, wall, 2000, WallKind.WALL));
        FogGrid all = FogGrid.empty(0, 0, 1400, 1400);
        AtomicInteger heavy = new AtomicInteger();
        LightService light = new LightService(new GameMapRepository(play.state(), mock(JdbcTemplate.class)),
                mock(FogService.class), caches, mock(ApplicationEventPublisher.class), play.transactions(),
                new FogThreads(Runnable::run, Runnable::run, Runnable::run, work -> {
                    heavy.incrementAndGet();
                    work.run();
                }, play.order(), play.state(), NO_SIGN_IN, FogProperties.DEFAULTS), play.state());

        assertThat(light.glows(large, fog(coarse, 14_000))).hasSize(1);
        assertThat(heavy).as("the fog is of the same board").hasValue(0);
        List<GlowDto> glows = light.glows(large, fog(all, 1400));
        assertThat(heavy).as("each light is moved to the fog's board").hasValue(1);

        assertThat(glows).singleElement().satisfies(glow -> {
            assertThat(glow.cellSize()).as("the fog's cells").isEqualTo(all.cell());
            double right = glow.left() + glow.cols() * (double) glow.cellSize();
            assertThat(right).isGreaterThan(700);
            assertThat(right - glow.cellSize() / 2.0).as("the middle of the last lit cells").isLessThan(wall + 5);
        });
    }

    @Test
    void onlyALightThatWallsDoNotStopIsAskedWhetherItStandsOpen() {
        assertThat(lights.shone(cave).open()).as("walls stop it").containsExactly(false);

        play.inTransaction(() -> {
            MapObject free = objects.findById(lamp.getId()).orElseThrow();
            free.setLight(new Light(4, "#ffeeaa", 0.5, false, true));
            objects.save(free);
        });

        assertThat(lights.shone(cave).open()).as("walls do not").containsExactly(true);
    }

    @Test
    void nothingShinesOnAMapThatIsNotDark() {
        assertThat(lights.shone(field).lit()).isEmpty();
        assertThat(lights.glows(field, FogContext.disabled())).isEmpty();
    }

    /** Most maps are such: their boards load without waiting for the threads that calculate. */
    @Test
    void whereNothingShinesNoThreadIsAskedFor() {
        Executor none = _ -> {
            throw new AssertionError("Nothing to work out");
        };
        LightService unlit = new LightService(new GameMapRepository(play.state(), mock(JdbcTemplate.class)),
                mock(FogService.class), caches, mock(ApplicationEventPublisher.class), play.transactions(),
                new FogThreads(none, none, none, none, play.order(), play.state(), NO_SIGN_IN, FogProperties.DEFAULTS), play.state());

        assertThat(unlit.glows(field, FogContext.disabled())).isEmpty();
    }
}
