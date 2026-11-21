package se.eris.rrpg.remoterpg;

import jakarta.persistence.EntityManagerFactory;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.domain.FogState;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.AddStrokeCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.FogUpdate;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SetVisionCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.FogChanged;
import se.eris.rrpg.remoterpg.service.DrawingCommands;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.WallCommands;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * A fog recalculation reads the board once, stores and sends nothing when an automatic one changes nothing, and leaves
 * what it computed in the cache rather than reading it back.
 */
@Import({TestcontainersConfiguration.class, FogRecalculationTests.Recorder.class})
@SpringBootTest(properties = "spring.jpa.properties.hibernate.generate_statistics=true")
class FogRecalculationTests {

    /** Every fog change published, from any thread (the automatic recalculations run on their own). */
    static class Recorder {
        final List<FogChanged> changes = new CopyOnWriteArrayList<>();

        @EventListener
        void on(FogChanged changed) {
            changes.add(changed);
        }

        /** The changes that bring a new fog to the GM: recalculations. */
        long recalculations(UUID mapId) {
            return changes.stream().filter(c -> c.mapId().equals(mapId) && c.gm() != null).count();
        }
    }

    @Autowired
    Recorder recorder;
    @Autowired
    SessionService sessions;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    WallCommands wallCommands;
    @Autowired
    DrawingCommands drawingCommands;
    @Autowired
    MapService maps;
    @Autowired
    FogService fog;
    @Autowired
    EntityManagerFactory factory;
    @Autowired
    PlatformTransactionManager transactions;
    @Autowired
    JdbcTemplate jdbc;

    ParticipantPrincipal gm;
    UUID sessionId;
    UUID mapId;
    UUID pc;

    @BeforeEach
    void setUp() {
        SessionInfo info = sessions.create(new CreateSessionRequest("Recalculated", "GM"));
        sessionId = info.sessionId();
        gm = new ParticipantPrincipal(info.participantId(), sessionId, Role.GM);
        mapId = sessions.snapshot(gm, sessionId).maps().getFirst().id();
        SessionInfo alice = sessions.join(new JoinSessionRequest(info.joinCode(), "Alice", null)).info();
        pc = tokenCommands.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.PC, "Alice", null, 210, 210, "#ff0000", alice.participantId(), null))
                .token().id();
        tokenCommands.setVision(gm, sessionId, mapId, new SetVisionCommand(pc, 6));
        wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(280, 100, 280, 400, WallKind.WALL));
    }

    private Statistics statistics() {
        return factory.unwrap(SessionFactory.class).getStatistics();
    }

    /** How many times queries reading the entity ran. */
    private long reads(String entity) {
        Statistics statistics = statistics();
        return List.of(statistics.getQueries()).stream()
                .filter(query -> query.contains(" " + entity + " "))
                .mapToLong(query -> statistics.getQueryStatistics(query).getExecutionCount())
                .sum();
    }

    /** Which write of the map's fog state is stored (written past Hibernate, so not in its statistics). */
    private Long storedVersion() {
        return jdbc.queryForList("select version from fog_state where map_id = ?", Long.class, mapId).stream()
                .findFirst().orElse(null);
    }

    /** How many times a stored fog state was read as a whole. */
    private long fogReads() {
        return statistics().getEntityStatistics(FogState.class.getName()).getLoadCount();
    }

    @Test
    void aRecalculationReadsTheWallsTokensAndObjectsOnce() {
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, false));
        statistics().clear();

        fog.recalculateNow(mapId);

        // From the board caches: none when they hold the campaign already.
        assertThat(reads("Wall")).isLessThanOrEqualTo(1);
        assertThat(reads("Token")).isLessThanOrEqualTo(1);
        assertThat(reads("MapObject")).isLessThanOrEqualTo(1);
        assertThat(reads("Stroke")).isLessThanOrEqualTo(1);
    }

    @Test
    void aRecalculationWithTheBoardInTheCachesReadsNone_andAChangeReadsItsKindAlone() {
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, false));
        fog.recalculateNow(mapId);
        statistics().clear();

        fog.recalculateNow(mapId);
        assertThat(reads("Wall") + reads("Token") + reads("MapObject") + reads("Stroke")).isZero();

        wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(1500, 1000, 1500, 1100, WallKind.WALL));
        statistics().clear();
        fog.recalculateNow(mapId);
        assertThat(reads("Wall")).isOne();
        assertThat(reads("Token") + reads("MapObject") + reads("Stroke")).isZero();

        drawingCommands.addStroke(gm, sessionId, mapId, new AddStrokeCommand("#123456", 3, List.of(10.0, 10.0, 50.0, 60.0)));
        statistics().clear();
        fog.recalculateNow(mapId);
        assertThat(reads("Stroke")).isOne();
        assertThat(reads("Wall") + reads("Token") + reads("MapObject")).isZero();
    }

    @Test
    void anAutomaticRecalculationThatChangesNothingStoresAndSendsNothing() {
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, true));
        AwaitFog.done(fog);
        long before = recorder.recalculations(mapId);
        Long stored = storedVersion();

        // A wall far beyond what the PC sees: the fog stays as it is.
        wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(1500, 1000, 1500, 1100, WallKind.WALL));
        AwaitFog.done(fog);

        assertThat(recorder.recalculations(mapId)).isEqualTo(before);
        assertThat(storedVersion()).isEqualTo(stored);

        // The PC moving does change it.
        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, 420, 210, null, true));
        AwaitFog.done(fog);

        assertThat(recorder.recalculations(mapId)).isEqualTo(before + 1);
        assertThat(storedVersion()).isNotEqualTo(stored);
    }

    /**
     * An automatic recalculation reads the tokens from the token cache as the move left them, never as they were (the
     * cache forgets them before the recalculation is asked for), and what it read serves the next board read.
     */
    @Test
    void anAutomaticRecalculationSeesTheMovedPc_andItsReadServesTheBoard() {
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, true));
        AwaitFog.done(fog);
        sessions.snapshot(gm, sessionId); // the token cache holds the PC west of the wall
        // Beyond the wall from where the PC stands: not in sight.
        assertThat(fog.context(mapId).tokenVisible(TokenType.NPC, true, 420, 210)).isFalse();

        for (int x : new int[]{300, 360, 420}) {
            tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, x, 210, null, true));
        }
        AwaitFog.done(fog);

        assertThat(fog.context(mapId).tokenVisible(TokenType.NPC, true, 420, 210)).isTrue();
        statistics().clear();
        sessions.snapshot(gm, sessionId);
        assertThat(reads("Token")).isZero();
    }

    /**
     * In the map's fog turn a recalculation takes what the players knew from the cache, which holds the write that is
     * stored: the bitmaps are not read again.
     */
    @Test
    void aRecalculationAfterAnotherReadsNoStoredFog() {
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, false));
        fog.recalculateNow(mapId);
        statistics().clear();

        fog.recalculateNow(mapId);
        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, 420, 210, null, true));
        fog.recalculateNow(mapId);

        assertThat(fogReads()).isZero();
        assertThat(fog.context(mapId).tokenVisible(TokenType.NPC, true, 560, 210)).isTrue(); // past the wall now
    }

    /** Every write of the fog state is a new version, never one given before: not even to a row written again. */
    @Test
    void everyWriteIsANewVersion_alsoAfterTheExplorationIsReset() {
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, false)); // the first write
        java.util.Set<Long> versions = new java.util.HashSet<>();
        versions.add(storedVersion());
        fog.recalculateNow(mapId);
        versions.add(storedVersion());
        fog.resetExploration(mapId);
        assertThat(storedVersion()).isNull(); // nothing stored without automatic recalculation
        fog.recalculateNow(mapId);
        versions.add(storedVersion());

        assertThat(versions).hasSize(3).doesNotContainNull();
    }

    @Test
    void theGmsRecalculationIsSentEvenWhenNothingChanged() {
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, false));
        long before = recorder.recalculations(mapId);

        fog.recalculateNow(mapId);
        fog.recalculateNow(mapId);

        assertThat(recorder.recalculations(mapId)).isEqualTo(before + 2);
    }

    @Test
    void afterARecalculationTheFogIsServedFromMemory_asStored() {
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, false));
        fog.recalculateNow(mapId);
        statistics().clear();

        var kept = fog.context(mapId).toDto();

        assertThat(statistics().getPrepareStatementCount()).isZero();
        assertThat(statistics().getConnectCount()).isZero();
        // What was kept is what is stored: read back, it is the same.
        fog.invalidate(new FogChanged(sessionId, mapId, null, null));
        assertThat(fog.context(mapId).toDto()).isEqualTo(kept);
    }

    /**
     * The GM's recalculation and another at the same moment (an automatic one on its own thread, say): the second
     * waits for the first, and tells the players what changed since the first, not since before either. A goblin the
     * first one showed and the second hid again is hidden for the players.
     */
    @Test
    void aRecalculationWaitingForAnotherTellsThePlayersWhatChangedSinceThatOne() throws Exception {
        UUID goblin = tokenCommands.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.NPC, "Goblin", null, 210, 1000, "#00ff00", null, null)).token().id();
        tokenCommands.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(goblin, true));
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, false)); // the goblin is out of sight
        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, 210, 800, null, true));
        int sent = recorder.changes.size();

        TransactionTemplate transaction = new TransactionTemplate(transactions);
        CountDownLatch computed = new CountDownLatch(1);
        CountDownLatch commit = new CountDownLatch(1);
        ExecutorService threads = Executors.newFixedThreadPool(2);
        try {
            Future<?> first = threads.submit(() -> transaction.executeWithoutResult(_ -> {
                fog.recalculateNow(mapId); // the PC sees the goblin
                computed.countDown();
                awaitQuietly(commit);
            }));
            assertThat(computed.await(10, TimeUnit.SECONDS)).isTrue();
            tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, 210, 210, null, true));
            // Out of sight again, once the first is saved
            Future<?> second = threads.submit(() -> transaction.executeWithoutResult(_ -> fog.recalculateNow(mapId)));
            awaitALockWaitedFor();
            commit.countDown();
            first.get(10, TimeUnit.SECONDS);
            second.get(10, TimeUnit.SECONDS);
        } finally {
            commit.countDown();
            threads.shutdownNow();
        }

        // The players follow what they are told, one change after the other
        boolean seen = false;
        int told = 0;
        for (FogChanged change : recorder.changes.subList(sent, recorder.changes.size())) {
            if (!change.mapId().equals(mapId) || change.players() == null) {
                continue;
            }
            FogUpdate update = change.players().fogUpdate();
            if (update.revealedTokens().stream().anyMatch(t -> t.id().equals(goblin))) {
                seen = true;
            }
            if (update.hiddenTokenIds().contains(goblin)) {
                seen = false;
            }
            told++;
        }
        assertThat(told).isEqualTo(2);
        assertThat(seen).as("the goblin is still shown to the players").isFalse();
    }

    /** Waits until a transaction waits for a lock another one holds. */
    private void awaitALockWaitedFor() throws InterruptedException {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
        while (jdbc.queryForObject("select count(*) from pg_locks where not granted", Integer.class) == 0) {
            assertThat(System.nanoTime()).as("a transaction waiting for a lock").isLessThan(deadline);
            Thread.sleep(5);
        }
    }

    private static void awaitQuietly(CountDownLatch latch) {
        try {
            latch.await(10, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
