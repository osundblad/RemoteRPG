package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.JdbcTemplate;
import se.eris.rrpg.remoterpg.config.FogProperties;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.domain.BoardPoint;
import se.eris.rrpg.remoterpg.domain.FogState;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.fog.FogCalculator;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.fog.FogGrid;
import se.eris.rrpg.remoterpg.repository.FogStateRepository;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.TestPlayState;

import java.time.Clock;
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.UnaryOperator;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

/**
 * What the players know of a map's fog is worked out of the campaign's committed state, once per commit, with no
 * database; a change of the fog takes the campaign's turn and reads it as the transaction has it; a recalculation keeps
 * what it computed and tells the players once it commits.
 */
class FogViewTests {

    private static final RrpgAuthProperties NO_SIGN_IN = new RrpgAuthProperties(false, List.of());

    private final GameSession session = new GameSession("Campaign", "JOIN");
    private final UUID campaign = session.getId();
    private final GameMap map = new GameMap(campaign, "Map", 0, true);
    private final GameMap dark = new GameMap(campaign, "Dark", 1, false);
    private final Token pc = new Token(campaign, map.getId(), TokenType.PC, "Hero", 700, 700, "#fff", null, null);
    private final TestPlayState play = new TestPlayState();
    private final ApplicationEventPublisher events = mock(ApplicationEventPublisher.class);
    private final GameMapRepository maps = new GameMapRepository(play.state(), mock(JdbcTemplate.class));
    private final FogStateRepository states = new FogStateRepository(play.state());
    private final UndoStash undo = new UndoStash(Duration.ofMinutes(30), 50, Clock.systemUTC());
    private final BoardCaches caches;
    private final FogService fog;

    FogViewTests() {
        map.setFogEnabled(true);
        pc.setVisionRadius(3);
        FogGrid explored = FogGrid.empty(map.getOriginX(), map.getOriginY(), map.getWorldWidth(), map.getWorldHeight());
        explored.addPolygon(new double[]{0, 0, 100, 0, 100, 100, 0, 100}, 0, 0, 1_000);
        FogState stored = new FogState(map.getId(), explored.toBytes(), explored.toBytes(), null, new byte[0]);
        play.campaign(campaign, session, map, dark, pc, stored);
        caches = new BoardCaches(new TokenCache(play.state()), new WallCache(play.state()),
                new ObjectCache(play.state()), new StrokeCache(play.state()), new NoteCache(play.state()),
                new FloorCache(play.state()));
        fog = new FogService(maps, states, events, play.transactions(),
                new FogThreads(Runnable::run, Runnable::run, Runnable::run, Runnable::run, play.order(),
                        play.state(), NO_SIGN_IN, FogProperties.DEFAULTS), caches, play.state(),
                new LightChanges(events), undo);
    }

    @Test
    void thePlayersFogIsTheCommittedOne_workedOutOncePerCommit() {
        FogContext context = fog.context(map.getId());
        assertThat(context.enabled()).isTrue();
        assertThat(context.explored().cardinality()).isPositive();
        assertThat(fog.context(map.getId())).isSameAs(context);
        assertThat(fog.isRevealed(map.getId())).isTrue();
        assertThat(fog.isRevealed(dark.getId())).isFalse();
        assertThat(fog.isRevealedIn(campaign, map.getId())).isTrue();
        assertThat(fog.isRevealedIn(UUID.randomUUID(), map.getId())).as("of another campaign").isFalse();
        assertThat(fog.isRevealedIn(campaign, dark.getId())).isFalse();
        assertThat(fog.context(dark.getId()).enabled()).isFalse();

        play.inTransaction(() -> states.findById(map.getId()).orElseThrow().setExplored(new byte[0]));
        assertThat(fog.context(map.getId())).isNotSameAs(context);
        assertThat(fog.context(map.getId()).explored().cardinality()).isZero();
    }

    @Test
    void aMapThereIsNoneOfIsHiddenWithoutFog() {
        UUID unknown = UUID.randomUUID();
        assertThat(fog.context(unknown).enabled()).isFalse();
        assertThat(fog.isRevealed(unknown)).isFalse();
        assertThat(fog.stateTurnsHidden(unknown)).isTrue();
        assertThat(fog.lockedContext(unknown).enabled()).isFalse();
    }

    @Test
    void theFogTurnIsTheCampaignsTurn_andSeesWhatTheTransactionChanged() {
        play.inTransaction(() -> {
            FogContext before = fog.lockedContext(map.getId());
            assertThat(before.explored().cardinality()).isPositive();
            assertThat(takenElsewhere()).isTrue();

            states.findById(map.getId()).ifPresent(states::delete);
            assertThat(fog.lockedContext(map.getId()).explored().cardinality()).isZero();
            assertThat(fog.context(map.getId()).explored().cardinality()).isPositive(); // not committed yet
        });
        assertThat(fog.context(map.getId()).explored().cardinality()).isZero();
    }

    @Test
    void anExplorationStartedOver_isForgottenFromTheMapsPicturesKeptForUndo() {
        UUID gm = UUID.randomUUID();
        FogService.Bitmaps explored = new FogService.Bitmaps(new byte[1], new byte[1], null, null);
        UndoStash.Picture picture = new UndoStash.Picture(null, 1, 0, 0,
                new UndoStash.Board(0, 0, 700, 700, explored,
                        new UndoStash.Left(UUID.randomUUID(), 700, 700, "shown")));
        UUID beforeReset = UUID.randomUUID();
        undo.entry(beforeReset, campaign, map.getId(), gm).picture = picture;

        play.inTransaction(() -> fog.resetExploration(map.getId()));

        assertThat(undo.peek(beforeReset, campaign, gm).picture).isEqualTo(picture.withoutFog());
        UUID beforeImport = UUID.randomUUID();
        undo.entry(beforeImport, campaign, map.getId(), gm).picture = picture;

        play.inTransaction(() -> fog.onMapReplaced(maps.findById(map.getId()).orElseThrow(),
                fog.lockedContext(map.getId())));

        assertThat(undo.peek(beforeImport, campaign, gm).picture.board().fog()).isNull();
    }

    @Test
    void theGmsRecalculationKeepsWhatThePcsSee_andTellsOnceItCommits() {
        play.inTransaction(() -> {
            fog.recalculateNow(map.getId());
            verify(events).publishEvent(any(FogChanged.class));
        });
        FogContext now = fog.context(map.getId());
        assertThat(now.visible().at(pc.getX(), pc.getY())).isTrue();
        assertThat(now.explored().at(pc.getX(), pc.getY())).isTrue();
        assertThat(now.explored().at(50, 50)).isTrue(); // what was explored stays
    }

    @Test
    void anAutomaticRecalculationRunsOnceTheChangeCommits_inATransactionOfItsOwn() {
        play.inTransaction(() -> {
            GameMap automatic = maps.findById(map.getId()).orElseThrow();
            automatic.setAutoRecalculateFog(true);
        });
        play.inTransaction(() -> {
            fog.autoRecalculate(map.getId());
            verify(events, never()).publishEvent(any());
        });
        verify(events, atLeastOnce()).publishEvent(any(FogChanged.class));
        assertThat(fog.context(map.getId()).visible().at(pc.getX(), pc.getY())).isTrue();
        assertThat(fog.recalculationsDone()).isTrue();
    }

    @Test
    void aHeavyMapIsRecalculatedToo_withTheWayAPcWentExplored() {
        play.inTransaction(() -> {
            GameMap mine = maps.findById(map.getId()).orElseThrow();
            mine.setAutoRecalculateFog(true);
            mine.setExploreAlongWay(true);
            for (int i = 0; i < 160; i++) {
                Token other = new Token(campaign, map.getId(), TokenType.PC, "Other", 1_200, 700, "#fff", null, null);
                other.setVisionRadius(1);
                play.state().save(Kinds.TOKEN, other);
            }
        });
        assertThat(fog.context(map.getId()).explored().at(300, 700)).isFalse();

        play.inTransaction(() -> {
            fog.exploreAlong(maps.findById(map.getId()).orElseThrow(), UUID.randomUUID(), pc,
                    List.of(new BoardPoint(300, 700), new BoardPoint(700, 700)));
            fog.autoRecalculate(map.getId());
        });
        assertThat(fog.context(map.getId()).explored().at(300, 700)).isTrue();
        assertThat(fog.context(map.getId()).visible().at(700, 700)).isTrue();
        assertThat(fog.context(map.getId()).visible().at(300, 700)).isFalse();
    }

    /** Whatever makes it slow: here it is given no time at all as an ordinary map. */
    @Test
    void aMapThatTakesLongWithoutLookingItIsBegunAgainOnTheThreadsForHeavyOnes() {
        play.inTransaction(() -> {
            GameMap mine = maps.findById(map.getId()).orElseThrow();
            mine.setAutoRecalculateFog(true);
            mine.setExploreAlongWay(true);
        });
        AtomicInteger heavy = new AtomicInteger();
        FogThreads threads = new FogThreads(Runnable::run, Runnable::run, Runnable::run, work -> {
            heavy.incrementAndGet();
            work.run();
        }, play.order(), Duration.ofNanos(1), UnaryOperator.identity());
        FogService slow = new FogService(maps, states, events, play.transactions(), threads, caches, play.state(),
                new LightChanges(events), undo);

        play.inTransaction(() -> slow.recalculateNow(map.getId()));
        assertThat(heavy).as("the GM's button").hasValue(1);
        assertThat(slow.context(map.getId()).visible().at(700, 700)).isTrue();

        FogContext look = slow.previewContext(campaign, map.getId(), 1_200, 700, 3);
        assertThat(heavy).as("a look from a spot").hasValue(2);
        assertThat(look.visible().at(1_200, 700)).isTrue();

        play.inTransaction(() -> {
            slow.exploreAlong(maps.findById(map.getId()).orElseThrow(), UUID.randomUUID(), pc,
                    List.of(new BoardPoint(300, 700), new BoardPoint(700, 700)));
            slow.autoRecalculate(map.getId());
        });
        assertThat(heavy).as("in the background, and the way").hasValue(4);
        assertThat(slow.context(map.getId()).explored().at(300, 700)).isTrue();
        assertThat(slow.context(map.getId()).visible().at(700, 700)).isTrue();
    }

    @Test
    void lookingFromSpotAfterSpotOnADarkMap_worksOutTheLampsLightOnce() {
        play.inTransaction(() -> {
            GameMap changed = maps.findById(map.getId()).orElseThrow();
            changed.setDark(true);
            Token carries = new TokenRepository(play.state()).findById(pc.getId()).orElseThrow();
            carries.setLight(new Light(4, "#ffeeaa", 0.5, true, true));
        });
        FogCalculator.Memo memo = caches.walls().committedFogMemo(campaign, map.getId());
        assertThat(memo.workedOut()).isZero();

        play.readOnly(() -> fog.previewContext(campaign, map.getId(), 500, 500, 10));
        assertThat(memo.workedOut()).as("the lamp's light and the first spot").isEqualTo(2);
        play.readOnly(() -> fog.previewContext(campaign, map.getId(), 570, 500, 10));
        assertThat(memo.workedOut()).as("the second spot too").isEqualTo(3);
    }

    /** Whether another thread finds the campaign's turn taken. */
    private boolean takenElsewhere() {
        CompletableFuture<Boolean> taken = new CompletableFuture<>();
        Thread.ofVirtual().start(() -> {
            boolean free = play.order().tryLock(campaign);
            if (free) {
                play.order().unlock(campaign);
            }
            taken.complete(!free);
        });
        return taken.orTimeout(5, TimeUnit.SECONDS).join();
    }
}
