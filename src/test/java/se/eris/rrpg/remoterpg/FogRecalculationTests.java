package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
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
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.store.CampaignStore;
import se.eris.rrpg.remoterpg.service.FogChanged;
import se.eris.rrpg.remoterpg.service.DrawingCommands;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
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
@Import({TestcontainersConfiguration.class, CountedSql.class, FogRecalculationTests.Recorder.class})
@SpringBootTest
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
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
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
    CountedSql.Counter sql;
    @Autowired
    CampaignStore store;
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
        mapId = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
        SessionInfo alice = members.join(new JoinSessionRequest(info.joinCode(), "Alice", null)).info();
        pc = tokenCommands.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.PC, "Alice", null, 210, 210, "#ff0000", alice.participantId(), null))
                .token().id();
        tokenCommands.setVision(gm, sessionId, mapId, new SetVisionCommand(pc, 6));
        wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(280, 100, 280, 400, WallKind.WALL));
    }

    /** When the map's fog state was last written; null when none is stored. */
    private java.time.OffsetDateTime storedAt() {
        return jdbc.queryForList("select updated_at from fog_state where map_id = ?", java.time.OffsetDateTime.class,
                mapId).stream().findFirst().orElse(null);
    }

    /**
     * A recalculation reads the board from memory, after changes too: nothing is read from the database, and what it
     * writes is the fog state alone.
     */
    @Test
    void aRecalculationReadsNothingFromTheDatabase_andWritesTheFogStateAlone() {
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, false));
        long loads = store.loads();
        sql.clear();

        fog.recalculateNow(mapId);
        wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(1500, 1000, 1500, 1100, WallKind.WALL));
        drawingCommands.addStroke(gm, sessionId, mapId, new AddStrokeCommand("#123456", 3, List.of(10.0, 10.0, 50.0, 60.0)));
        fog.recalculateNow(mapId);

        assertThat(store.loads()).isEqualTo(loads);
        assertThat(sql.statements()).allSatisfy(statement -> assertThat(statement).doesNotStartWith("select"));
        assertThat(sql.statements()).filteredOn(statement -> statement.startsWith("insert into fog_state")).hasSize(2);
    }

    @Test
    void anAutomaticRecalculationThatChangesNothingStoresAndSendsNothing() {
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, true));
        AwaitFog.done(fog);
        long before = recorder.recalculations(mapId);
        var stored = storedAt();

        // A wall far beyond what the PC sees: the fog stays as it is.
        wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(1500, 1000, 1500, 1100, WallKind.WALL));
        AwaitFog.done(fog);

        assertThat(recorder.recalculations(mapId)).isEqualTo(before);
        assertThat(storedAt()).isEqualTo(stored);

        // The PC moving does change it.
        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, 420, 210, null, true));
        AwaitFog.done(fog);

        assertThat(recorder.recalculations(mapId)).isEqualTo(before + 1);
        assertThat(storedAt()).isAfter(stored);
    }

    /**
     * An automatic recalculation reads the tokens from the token cache as the move left them, never as they were (the
     * cache forgets them before the recalculation is asked for), and what it read serves the next board read.
     */
    @Test
    void anAutomaticRecalculationSeesTheMovedPc_andItsReadServesTheBoard() {
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, true));
        AwaitFog.done(fog);
        snapshots.snapshot(gm, sessionId); // the token cache holds the PC west of the wall
        // Beyond the wall from where the PC stands: not in sight.
        assertThat(fog.context(mapId).tokenVisible(TokenType.NPC, true, 420, 210)).isFalse();

        for (int x : new int[]{300, 360, 420}) {
            tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, x, 210, null, true));
        }
        AwaitFog.done(fog);

        assertThat(fog.context(mapId).tokenVisible(TokenType.NPC, true, 420, 210)).isTrue();
        sql.clear();
        snapshots.snapshot(gm, sessionId);
        assertThat(sql.statements()).noneMatch(statement -> statement.contains(" token "));
    }

    /** A recalculation after another starts from what the first kept, in memory: the stored fog is not read. */
    @Test
    void aRecalculationAfterAnotherReadsNoStoredFog() {
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, false));
        fog.recalculateNow(mapId);
        sql.clear();

        fog.recalculateNow(mapId);
        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, 420, 210, null, true));
        fog.recalculateNow(mapId);

        assertThat(sql.statements()).noneMatch(statement -> statement.startsWith("select"));
        assertThat(fog.context(mapId).tokenVisible(TokenType.NPC, true, 560, 210)).isTrue(); // past the wall now
    }

    /** Resetting the exploration drops the stored fog; the next recalculation stores it again. */
    @Test
    void resettingTheExplorationDropsTheStoredFog_untilTheNextRecalculation() {
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, false)); // the first write
        assertThat(storedAt()).isNotNull();
        fog.resetExploration(mapId);
        assertThat(storedAt()).isNull(); // nothing stored without automatic recalculation
        assertThat(fog.context(mapId).explored().cardinality()).isZero();
        fog.recalculateNow(mapId);
        assertThat(storedAt()).isNotNull();
        assertThat(fog.context(mapId).explored().cardinality()).isPositive();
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
        sql.clear();

        var kept = fog.context(mapId).toDto();

        assertThat(sql.statements()).isEmpty();
        assertThat(sql.connections()).isZero();
        assertThat(kept.cols()).isPositive();
    }

    /**
     * The GM's recalculation and another at the same moment (an automatic one on its own thread, say): the second
     * waits for the first, which holds the campaign's turn, and tells the players what changed since the first, not
     * since before either. A goblin the first one showed and the second hid again is hidden for the players.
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
            // Out of sight again: the PC goes back, and the fog is recalculated, once the first is saved
            Future<?> second = threads.submit(() -> {
                tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, 210, 210, null, true));
                transaction.executeWithoutResult(_ -> fog.recalculateNow(mapId));
            });
            Thread.sleep(300);
            assertThat(second).as("waits for the first, in the campaign's turn").isNotDone();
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

    private static void awaitQuietly(CountDownLatch latch) {
        try {
            latch.await(10, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
