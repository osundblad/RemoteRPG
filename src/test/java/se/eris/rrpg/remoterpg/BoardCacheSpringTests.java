package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.AddNoteCommand;
import se.eris.rrpg.remoterpg.dto.AddObjectCommand;
import se.eris.rrpg.remoterpg.dto.BoardSnapshot;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.EraseStrokeCommand;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.MoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.MoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.NoteDto;
import se.eris.rrpg.remoterpg.dto.RemoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.dto.UpdateNoteCommand;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.dto.WallIdCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.store.CampaignStore;
import se.eris.rrpg.remoterpg.service.DrawingCommands;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.NoteCommands;
import se.eris.rrpg.remoterpg.service.ObjectCommands;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.StrokeCache;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.UndoService;
import se.eris.rrpg.remoterpg.service.WallCache;
import se.eris.rrpg.remoterpg.service.WallCommands;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * A campaign's walls, objects, drawings and notes are read once for its boards and the fog, and every change shows in the next board
 * read and in the automatic fog: the caches never show the board as it was. A PC west of x = 280 looks east at a
 * goblin at (420, 210).
 */
@ApplicationTest
class BoardCacheSpringTests {

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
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
    DrawingCommands drawingCommands;
    @Autowired
    NoteCommands noteCommands;
    @Autowired
    FogService fog;
    @Autowired
    CampaignStore store;
    @Autowired
    StrokeCache strokes;
    @Autowired
    WallCache walls;

    UUID sessionId;
    UUID mapId;
    ParticipantPrincipal gm;
    ParticipantPrincipal player;

    /** How many times a campaign was read from the database: once, when it was first needed. */
    private long loads() {
        return store.loads();
    }

    private MapBoardDto board() {
        return board(gm);
    }

    private MapBoardDto board(ParticipantPrincipal viewer) {
        BoardSnapshot snapshot = snapshots.snapshot(viewer, null, sessionId, false, null);
        return snapshot.maps().stream().filter(m -> m.id().equals(mapId)).findFirst().orElseThrow();
    }

    /** Whether the players see the goblin's square, once the automatic recalculations are done. */
    private boolean goblinSeen() {
        AwaitFog.done(fog);
        return fog.context(mapId).tokenVisible(TokenType.NPC, true, 420, 210, 1);
    }

    @BeforeEach
    void setUp() {
        SessionInfo info = sessions.create(new CreateSessionRequest("Walled", "GM"), null);
        sessionId = info.sessionId();
        gm = new ParticipantPrincipal(info.participantId(), sessionId, Role.GM);
        mapId = snapshots.snapshot(gm, null, sessionId, false, null).maps().getFirst().id();
        SessionInfo alice = members.join(new JoinSessionRequest(info.joinCode(), "Alice", null), null).info();
        player = new ParticipantPrincipal(alice.participantId(), sessionId, Role.PLAYER);
        UUID pc = tokenCommands.addToken(gm, sessionId, mapId,
                Dtos.addToken(TokenType.PC, "Alice", null, 210, 210, "#ff0000", alice.participantId(), null))
                .token().id();
        tokenCommands.setVision(gm, sessionId, mapId, Dtos.setVision(pc, 6));
        UUID goblin = tokenCommands.addToken(gm, sessionId, mapId,
                Dtos.addToken(TokenType.NPC, "Goblin", null, 420, 210, "#00ff00", null, null)).token().id();
        tokenCommands.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(goblin, true));
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, true));
    }

    @Test
    void aCampaignsWallsAndObjectsAreReadOnceForItsBoards() {
        wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(1500, 100, 1500, 400, WallKind.WALL));
        objectCommands.addObject(gm, sessionId, mapId, new AddObjectCommand("Cart", null, 1600, 210, 1, 1, false,
                null, null));
        AwaitFog.done(fog);
        board(); // fills the caches
        long loads = loads();

        assertThat(board().walls()).hasSize(1);
        assertThat(board().objects()).hasSize(1);
        fog.recalculateNow(mapId);
        assertThat(loads()).isEqualTo(loads);
    }

    @Test
    void aWallAddedOrRemovedShowsOnTheBoardAndInTheFog() {
        assertThat(goblinSeen()).isTrue();
        board();

        UUID wall = wallCommands.addWall(gm, sessionId, mapId,
                Dtos.addWall(280, 100, 280, 400, WallKind.WALL)).getFirst().wall().id();
        assertThat(goblinSeen()).isFalse();
        assertThat(board().walls()).extracting(WallDto::id).containsExactly(wall);

        wallCommands.removeWall(gm, sessionId, mapId, new WallIdCommand(wall));
        assertThat(goblinSeen()).isTrue();
        assertThat(board().walls()).isEmpty();
    }

    @Test
    void aDoorOpenedLetsTheFogThrough() {
        UUID door = wallCommands.addWall(gm, sessionId, mapId,
                Dtos.addWall(280, 100, 280, 400, WallKind.DOOR)).getFirst().wall().id();
        assertThat(goblinSeen()).isFalse();
        board();

        wallCommands.toggleDoor(gm, sessionId, mapId, new WallIdCommand(door));

        assertThat(goblinSeen()).isTrue();
        assertThat(board().walls()).extracting(WallDto::doorOpen).containsExactly(true);
    }

    @Test
    void aWallPutBackByUndoBlocksTheFogAgain() {
        UUID wall = wallCommands.addWall(gm, sessionId, mapId,
                Dtos.addWall(280, 100, 280, 400, WallKind.WALL)).getFirst().wall().id();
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

        objectCommands.updateObject(gm, sessionId, mapId, Dtos.updateObject(cart, "Cart", null, 1, 4, false,
                false, true, false, null, null, null, null, null, null));
        assertThat(goblinSeen()).isFalse();
        assertThat(board().objects()).extracting(MapObjectDto::blocksVision).containsExactly(true);

        objectCommands.moveObject(gm, sessionId, mapId, new MoveObjectCommand(cart, 350, 900, 0, true));
        assertThat(goblinSeen()).isTrue();
        assertThat(board().objects()).extracting(MapObjectDto::y).containsExactly(900.0);

        objectCommands.removeObject(gm, sessionId, mapId, Dtos.removeObject(cart));
        assertThat(board().objects()).isEmpty();
    }

    @Test
    void drawingsDrawnErasedClearedAndPutBackShowOnTheBoard() {
        board();
        UUID gms = drawingCommands.addStroke(gm, sessionId, mapId,
                Dtos.addStroke("#123456", 3, List.of(1500.0, 10.0, 1550.0, 60.0))).stroke().id();
        UUID players = drawingCommands.addStroke(gm, sessionId, mapId,
                Dtos.addStroke("#654321", 3, List.of(1500.0, 100.0, 1550.0, 160.0), true)).stroke().id();
        assertThat(board().strokes()).extracting(StrokeDto::id).containsExactly(gms, players);

        UUID undoId = UUID.randomUUID();
        drawingCommands.eraseStroke(gm, sessionId, mapId, new EraseStrokeCommand(gms, undoId));
        assertThat(board().strokes()).extracting(StrokeDto::id).containsExactly(players);
        undo.restore(gm, sessionId, new RestoreCommand(undoId));
        assertThat(board().strokes()).extracting(StrokeDto::id).containsExactly(gms, players);

        drawingCommands.clearPlayerStrokes(gm, sessionId, mapId, null);
        assertThat(board().strokes()).extracting(StrokeDto::id).containsExactly(gms);
        drawingCommands.clearStrokes(gm, sessionId, mapId, null);
        assertThat(board().strokes()).isEmpty();
    }

    /**
     * A map's records stand from commit to commit until one of its things of that kind changes: a busy map's drawings
     * are not read again, every point of them, for each token moved.
     */
    @Test
    void aTokenMovedOrADoorOpenedReadsNoDrawingAgain_andADrawingAddedIsRead() {
        UUID door = wallCommands.addWall(gm, sessionId, mapId,
                Dtos.addWall(1500, 100, 1500, 400, WallKind.DOOR)).getFirst().wall().id();
        UUID mark = drawingCommands.addStroke(gm, sessionId, mapId,
                Dtos.addStroke("#123456", 3, List.of(410.0, 200.0, 430.0, 220.0))).stroke().id();
        UUID orc = tokenCommands.addToken(gm, sessionId, mapId,
                Dtos.addToken(TokenType.NPC, "Orc", null, 700, 700, "#00ff00", null, null)).token().id();
        AwaitFog.done(fog);
        List<StrokeDto> drawn = strokes.committedOnMap(sessionId, mapId);
        List<WallDto> built = walls.committedOnMap(sessionId, mapId);

        tokenCommands.moveToken(gm, sessionId, mapId, Dtos.moveToken(orc, 770, 700, true));
        AwaitFog.done(fog);

        assertThat(strokes.committedOnMap(sessionId, mapId)).isSameAs(drawn);
        assertThat(walls.committedOnMap(sessionId, mapId)).isSameAs(built);

        wallCommands.toggleDoor(gm, sessionId, mapId, new WallIdCommand(door));
        AwaitFog.done(fog);

        assertThat(strokes.committedOnMap(sessionId, mapId)).isSameAs(drawn);
        assertThat(walls.committedOnMap(sessionId, mapId)).isNotSameAs(built)
                .singleElement().satisfies(wall -> assertThat(wall.doorOpen()).isTrue());

        UUID second = drawingCommands.addStroke(gm, sessionId, mapId,
                Dtos.addStroke("#654321", 3, List.of(10.0, 20.0, 30.0, 40.0))).stroke().id();

        assertThat(strokes.committedOnMap(sessionId, mapId)).extracting(StrokeDto::id).containsExactly(mark, second);
        assertThat(board().strokes()).extracting(StrokeDto::id).containsExactly(mark, second);
    }

    @Test
    void aGmsDrawingBehindAWallComesToThePlayersWhenTheWallGoes_withoutReadingTheDrawingsAgain() {
        UUID wall = wallCommands.addWall(gm, sessionId, mapId,
                Dtos.addWall(280, 100, 280, 400, WallKind.WALL)).getFirst().wall().id();
        // A GM's drawing stays known once its place is explored: the PC must not have looked past the wall yet.
        wallCommands.resetExploration(gm, sessionId, mapId);
        UUID mark = drawingCommands.addStroke(gm, sessionId, mapId,
                Dtos.addStroke("#123456", 3, List.of(410.0, 200.0, 430.0, 220.0))).stroke().id();
        assertThat(goblinSeen()).isFalse();
        assertThat(board(player).strokes()).isEmpty();
        long loads = loads();

        wallCommands.removeWall(gm, sessionId, mapId, new WallIdCommand(wall));

        assertThat(goblinSeen()).isTrue();
        assertThat(board(player).strokes()).extracting(StrokeDto::id).containsExactly(mark);
        assertThat(loads()).isEqualTo(loads);
    }

    @Test
    void notesAddedChangedMovedAndRemovedShowOnTheBoard_thePlayersSeeingTheRevealedOnesWithoutTheGmsText() {
        board();
        board(player);
        UUID chest = noteCommands.addNote(gm, sessionId, mapId, new AddNoteCommand(UUID.randomUUID(), "Chest", 100, 100))
                .note().id();
        assertThat(board().notes()).extracting(NoteDto::title).containsExactly("Chest");
        assertThat(board(player).notes()).isEmpty();

        noteCommands.updateNote(gm, sessionId, mapId, new UpdateNoteCommand(chest, "Chest", "Locked", "A trap", true));
        assertThat(board().notes()).extracting(NoteDto::gmText).containsExactly("A trap");
        assertThat(board(player).notes()).extracting(NoteDto::playerText, NoteDto::gmText)
                .containsExactly(org.assertj.core.groups.Tuple.tuple("Locked", null));

        noteCommands.moveNote(gm, sessionId, mapId, new MoveNoteCommand(chest, 300, 320, true));
        assertThat(board().notes()).extracting(NoteDto::x).containsExactly(300.0);

        long loads = loads();
        board();
        assertThat(loads()).isEqualTo(loads);

        noteCommands.removeNote(gm, sessionId, mapId, new RemoveNoteCommand(chest, null));
        assertThat(board().notes()).isEmpty();
    }
}
