package se.eris.rrpg.remoterpg;

import jakarta.persistence.EntityManagerFactory;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.AddObjectCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.BoardSnapshot;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.MoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.RemoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SetVisionCommand;
import se.eris.rrpg.remoterpg.dto.UpdateObjectCommand;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.dto.WallIdCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.ObjectCommands;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.UndoService;
import se.eris.rrpg.remoterpg.service.WallCommands;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * A campaign's walls and objects are read once for its boards and the fog, and every change shows in the next board
 * read and in the automatic fog: the caches never show the board as it was. A PC west of x = 280 looks east at a
 * goblin at (420, 210).
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(properties = "spring.jpa.properties.hibernate.generate_statistics=true")
class BoardCacheSpringTests {

    @Autowired
    SessionService sessions;
    @Autowired
    MapService maps;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    WallCommands wallCommands;
    @Autowired
    ObjectCommands objectCommands;
    @Autowired
    UndoService undo;
    @Autowired
    FogService fog;
    @Autowired
    EntityManagerFactory factory;

    UUID sessionId;
    UUID mapId;
    ParticipantPrincipal gm;

    private long loads(Class<?> entity) {
        Statistics statistics = factory.unwrap(SessionFactory.class).getStatistics();
        return statistics.getEntityStatistics(entity.getName()).getLoadCount();
    }

    private MapBoardDto board() {
        BoardSnapshot snapshot = sessions.snapshot(gm, sessionId);
        return snapshot.maps().stream().filter(m -> m.id().equals(mapId)).findFirst().orElseThrow();
    }

    /** Whether the players see the goblin's square, once the automatic recalculations are done. */
    private boolean goblinSeen() {
        AwaitFog.done(fog);
        return fog.context(mapId).tokenVisible(TokenType.NPC, true, 420, 210);
    }

    @BeforeEach
    void setUp() {
        SessionInfo info = sessions.create(new CreateSessionRequest("Walled", "GM"));
        sessionId = info.sessionId();
        gm = new ParticipantPrincipal(info.participantId(), sessionId, Role.GM);
        mapId = sessions.snapshot(gm, sessionId).maps().getFirst().id();
        SessionInfo alice = sessions.join(new JoinSessionRequest(info.joinCode(), "Alice", null)).info();
        UUID pc = tokenCommands.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.PC, "Alice", null, 210, 210, "#ff0000", alice.participantId(), null))
                .token().id();
        tokenCommands.setVision(gm, sessionId, mapId, new SetVisionCommand(pc, 6));
        UUID goblin = tokenCommands.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.NPC, "Goblin", null, 420, 210, "#00ff00", null, null)).token().id();
        tokenCommands.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(goblin, true));
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, true));
    }

    @Test
    void aCampaignsWallsAndObjectsAreReadOnceForItsBoards() {
        wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(1500, 100, 1500, 400, WallKind.WALL));
        objectCommands.addObject(gm, sessionId, mapId, new AddObjectCommand("Cart", null, 1600, 210, 1, 1, false,
                null, null));
        AwaitFog.done(fog);
        board(); // fills the caches
        long walls = loads(Wall.class);
        long objects = loads(MapObject.class);

        assertThat(board().walls()).hasSize(1);
        assertThat(board().objects()).hasSize(1);
        fog.recalculateNow(mapId);
        assertThat(loads(Wall.class)).isEqualTo(walls);
        assertThat(loads(MapObject.class)).isEqualTo(objects);
    }

    @Test
    void aWallAddedOrRemovedShowsOnTheBoardAndInTheFog() {
        assertThat(goblinSeen()).isTrue();
        board();

        UUID wall = wallCommands.addWall(gm, sessionId, mapId,
                new AddWallCommand(280, 100, 280, 400, WallKind.WALL)).wall().id();
        assertThat(goblinSeen()).isFalse();
        assertThat(board().walls()).extracting(WallDto::id).containsExactly(wall);

        wallCommands.removeWall(gm, sessionId, mapId, new WallIdCommand(wall));
        assertThat(goblinSeen()).isTrue();
        assertThat(board().walls()).isEmpty();
    }

    @Test
    void aDoorOpenedLetsTheFogThrough() {
        UUID door = wallCommands.addWall(gm, sessionId, mapId,
                new AddWallCommand(280, 100, 280, 400, WallKind.DOOR)).wall().id();
        assertThat(goblinSeen()).isFalse();
        board();

        wallCommands.toggleDoor(gm, sessionId, mapId, new WallIdCommand(door));

        assertThat(goblinSeen()).isTrue();
        assertThat(board().walls()).extracting(WallDto::doorOpen).containsExactly(true);
    }

    @Test
    void aWallPutBackByUndoBlocksTheFogAgain() {
        UUID wall = wallCommands.addWall(gm, sessionId, mapId,
                new AddWallCommand(280, 100, 280, 400, WallKind.WALL)).wall().id();
        UUID undoId = UUID.randomUUID();
        wallCommands.removeWall(gm, sessionId, mapId, new WallIdCommand(wall, undoId));
        assertThat(goblinSeen()).isTrue();
        board();

        undo.restore(gm, sessionId, new RestoreCommand(undoId));

        assertThat(goblinSeen()).isFalse();
        assertThat(board().walls()).extracting(WallDto::id).containsExactly(wall);
    }

    @Test
    void anObjectThatComesToBlockTheViewMovesOrGoesShowsOnTheBoardAndInTheFog() {
        UUID cart = objectCommands.addObject(gm, sessionId, mapId, new AddObjectCommand("Cart", null, 350, 210, 1, 4,
                false, null, null)).object().id();
        assertThat(goblinSeen()).isTrue();
        board();

        objectCommands.updateObject(gm, sessionId, mapId, new UpdateObjectCommand(cart, "Cart", null, 1, 4, false,
                false, true, false, null, null, null, null, null, null));
        assertThat(goblinSeen()).isFalse();
        assertThat(board().objects()).extracting(MapObjectDto::blocksVision).containsExactly(true);

        objectCommands.moveObject(gm, sessionId, mapId, new MoveObjectCommand(cart, 350, 900, 0, true));
        assertThat(goblinSeen()).isTrue();
        assertThat(board().objects()).extracting(MapObjectDto::y).containsExactly(900.0);

        objectCommands.removeObject(gm, sessionId, mapId, new RemoveObjectCommand(cart));
        assertThat(board().objects()).isEmpty();
    }
}
