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
import se.eris.rrpg.remoterpg.domain.FogState;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SetVisionCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.FogChanged;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.WallCommands;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;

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
    MapService maps;
    @Autowired
    FogService fog;
    @Autowired
    EntityManagerFactory factory;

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

    private long fogWrites() {
        return statistics().getEntityStatistics(FogState.class.getName()).getUpdateCount();
    }

    @Test
    void aRecalculationReadsTheWallsTokensAndObjectsOnce() {
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, false));
        statistics().clear();

        fog.recalculateNow(mapId);

        assertThat(reads("Wall")).isEqualTo(1);
        assertThat(reads("Token")).isEqualTo(1);
        assertThat(reads("MapObject")).isEqualTo(1);
    }

    @Test
    void anAutomaticRecalculationThatChangesNothingStoresAndSendsNothing() {
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, true));
        AwaitFog.done(fog);
        long before = recorder.recalculations(mapId);
        statistics().clear();

        // A wall far beyond what the PC sees: the fog stays as it is.
        wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(1500, 1000, 1500, 1100, WallKind.WALL));
        AwaitFog.done(fog);

        assertThat(recorder.recalculations(mapId)).isEqualTo(before);
        assertThat(fogWrites()).isZero();

        // The PC moving does change it.
        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, 420, 210, null, true));
        AwaitFog.done(fog);

        assertThat(recorder.recalculations(mapId)).isEqualTo(before + 1);
        assertThat(fogWrites()).isEqualTo(1);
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
}
