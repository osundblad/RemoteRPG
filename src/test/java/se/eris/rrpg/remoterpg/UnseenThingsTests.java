package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.AddNoteCommand;
import se.eris.rrpg.remoterpg.dto.AddObjectCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.EraseStrokeCommand;
import se.eris.rrpg.remoterpg.dto.EraseWallPartsCommand;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.FloorCommand;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.MoveStrokesCommand;
import se.eris.rrpg.remoterpg.dto.PlaceStrokesCommand;
import se.eris.rrpg.remoterpg.dto.RemoveFloorCommand;
import se.eris.rrpg.remoterpg.dto.ReorderFloorsCommand;
import se.eris.rrpg.remoterpg.dto.ReorderObjectsCommand;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.StyleStrokesCommand;
import se.eris.rrpg.remoterpg.dto.UpdateNoteCommand;
import se.eris.rrpg.remoterpg.dto.WallIdCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.DrawingCommands;
import se.eris.rrpg.remoterpg.service.FloorCommands;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.NoteCommands;
import se.eris.rrpg.remoterpg.service.ObjectCommands;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.ShownDrags;
import se.eris.rrpg.remoterpg.service.StoredPositions;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.UndoService;
import se.eris.rrpg.remoterpg.service.WallCommands;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * What the players hear of notes, objects, walls, floors and drawings on a map with fog of war: of one they see that it
 * changed or is gone, of another nothing. As {@link UnseenTokensTests} for PCs and NPCs.
 */
@ApplicationTest
class UnseenThingsTests {

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    NoteCommands notes;
    @Autowired
    ObjectCommands objects;
    @Autowired
    WallCommands walls;
    @Autowired
    FloorCommands floors;
    @Autowired
    DrawingCommands drawings;
    @Autowired
    UndoService undo;
    @Autowired
    MapService maps;
    @Autowired
    ImageService images;
    @Autowired
    FogService fog;
    @Autowired
    StoredPositions positions;
    @Autowired
    ShownDrags shownDrags;
    @Autowired
    BoardEventPublisher publisher;
    @Autowired
    BrokerMessageRecorder broker;

    /** Where the hero sees, and where nobody has been. */
    private static final double NEAR = 105;
    private static final double FAR = 1700;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;
    UUID texture;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Unseen things", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        mapId = campaign.mapId();
        player = campaign.player();
        texture = images.store(gm, sessionId, TestImages.png("Planks.png"), ImageType.FLOOR);
        UUID hero = tokenCommands.addToken(gm, sessionId, mapId,
                Dtos.addToken(TokenType.PC, "Hero", null, 35, 35, "#ff0000", null, null)).token().id();
        tokenCommands.setVision(gm, sessionId, mapId, Dtos.setVision(hero, 6));
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, false));
    }

    private void explore() {
        fog.recalculateNow(mapId);
    }

    private MapBoardDto playersMap() {
        return board(snapshots, player, sessionId).maps().getFirst();
    }

    private void publish(BoardEvent event) {
        publisher.publish(sessionId, event);
    }

    private void publish(List<BoardEvent> events) {
        events.forEach(this::publish);
    }

    private UUID note(boolean revealed) {
        UUID id = UUID.randomUUID();
        notes.addNote(gm, sessionId, mapId, new AddNoteCommand(id, "Clue", NEAR, NEAR));
        return revealed ? edit(id, true).note().id() : id;
    }

    private BoardEvent edit(UUID note, boolean revealed) {
        return notes.updateNote(gm, sessionId, mapId, new UpdateNoteCommand(note, "Clue", "Read", "Secret", revealed));
    }

    private UUID object(double at, boolean revealed) {
        UUID id = objects.addObject(gm, sessionId, mapId,
                new AddObjectCommand("Crate", null, at, at, 1, 1, false, null, null)).object().id();
        update(id, revealed);
        return id;
    }

    private List<BoardEvent> update(UUID object, boolean revealed) {
        return objects.updateObject(gm, sessionId, mapId, Dtos.updateObject(object, "Chest", null, 1, 1, false,
                revealed, false, false, null, null, null, null, null, false));
    }

    private List<BoardEvent> move(UUID object, double at, boolean done) {
        return objects.moveObject(gm, sessionId, mapId, new MoveObjectCommand(object, at, at, 0, done));
    }

    private UUID wall(double at) {
        return walls.addWall(gm, sessionId, mapId, Dtos.addWall(at, at, at + 140, at, WallKind.WALL)).getFirst()
                .wall().id();
    }

    private FloorCommand floor(UUID id, double at) {
        return new FloorCommand(id, "Planks", List.of(at, at, at + 70, at, at + 70, at + 70), texture, 4, 0, 0, 0,
                0, 1);
    }

    private UUID lay(double at) {
        return floors.addFloor(gm, sessionId, mapId, floor(UUID.randomUUID(), at)).floor().id();
    }

    private UUID draw(double at) {
        return drawings.addStroke(gm, sessionId, mapId,
                Dtos.addStroke("#000000", 4, List.of(at, at, at + 140, at))).stroke().id();
    }

    @Test
    void ofWhatTheyDoNotSeeThePlayersHearNothing_whateverIsDoneToIt() {
        UUID note = note(false);
        UUID hidden = object(NEAR, false);
        UUID far = object(FAR, true);
        UUID wall = wall(FAR);
        wall(FAR + 70); // cut by a door below
        UUID floor = lay(FAR);
        UUID other = lay(FAR + 70);
        UUID drawing = draw(FAR);
        draw(FAR + 70); // erased in part below
        explore();
        assertThat(playersMap()).satisfies(map -> {
            assertThat(map.notes()).isEmpty();
            assertThat(map.objects()).isEmpty();
            assertThat(map.walls()).isEmpty();
            assertThat(map.floors()).isEmpty();
            assertThat(map.strokes()).isEmpty();
        });
        UUID erased = UUID.randomUUID();
        UUID rubbed = UUID.randomUUID();

        try (BrokerMessageRecorder.Watch watch = broker.watch(BoardEventPublisher.playersTopic(sessionId))) {
            publish(edit(note, false));
            publish(notes.removeNote(gm, sessionId, mapId, Dtos.removeNote(note)));

            publish(objects.reorderObjects(gm, sessionId, mapId, new ReorderObjectsCommand(List.of(hidden, far))));
            publish(move(hidden, NEAR + 70, true));
            publish(move(far, FAR + 70, true));
            publish(update(hidden, false));
            publish(update(far, true));
            publish(objects.removeObject(gm, sessionId, mapId, Dtos.removeObject(hidden)));
            publish(objects.removeObject(gm, sessionId, mapId, Dtos.removeObject(far)));

            publish(walls.removeWall(gm, sessionId, mapId, new WallIdCommand(wall)));
            publish(walls.addWall(gm, sessionId, mapId,
                    Dtos.addWall(FAR + 90, FAR + 70, FAR + 160, FAR + 70, WallKind.DOOR)));
            publish(walls.eraseWallParts(gm, sessionId, mapId, new EraseWallPartsCommand(
                    List.of(new EraseWallPartsCommand.Part(wall(FAR + 140), List.of(
                            new EraseWallPartsCommand.Span(0.4, 0.6)))), erased)));
            publish(undo.restore(gm, sessionId, new RestoreCommand(erased)));

            publish(floors.reorderFloors(gm, sessionId, mapId, new ReorderFloorsCommand(List.of(floor, other))));
            publish(floors.updateFloor(gm, sessionId, mapId, floor(floor, FAR + 10)));
            publish(floors.removeFloor(gm, sessionId, mapId, new RemoveFloorCommand(floor, null)));

            publish(drawings.styleStrokes(gm, sessionId, mapId,
                    new StyleStrokesCommand(List.of(drawing), "#ff0000", null)));
            publish(drawings.moveStrokes(gm, sessionId, mapId, new MoveStrokesCommand(List.of(drawing), 10, 10)));
            publish(drawings.placeStrokes(gm, sessionId, mapId, new PlaceStrokesCommand(List.of(
                    new PlaceStrokesCommand.Place(drawing, List.of(FAR, FAR, FAR, FAR + 70))))));
            publish(drawings.eraseAlong(gm, sessionId, mapId,
                    Dtos.eraseAlong(List.of(FAR + 140, FAR + 70), 8, rubbed)));
            publish(undo.restore(gm, sessionId, new RestoreCommand(rubbed)));
            publish(drawings.eraseStroke(gm, sessionId, mapId, new EraseStrokeCommand(drawing, null)));
            publish(drawings.clearMyStrokes(gm, sessionId, mapId, null));
            draw(FAR);
            publish(drawings.clearStrokes(gm, sessionId, mapId, null));

            assertThat(watch.payloads()).isEmpty();
        }
    }

    @Test
    void whatTheySeeGoesForThem_putOutOfSight_orDeleted() {
        UUID note = note(true);
        UUID other = note(true);
        UUID crate = object(NEAR, true);
        UUID chest = object(NEAR, true);
        UUID barrel = object(NEAR, true);
        UUID wall = wall(NEAR);
        UUID floor = lay(NEAR);
        UUID rug = lay(NEAR);
        UUID drawing = draw(NEAR);
        UUID sketch = draw(NEAR);
        explore();

        try (BrokerMessageRecorder.Watch watch = broker.watch(BoardEventPublisher.playersTopic(sessionId))) {
            publish(edit(note, false));
            gone(watch, EventType.NOTE_REMOVED, note);
            publish(notes.removeNote(gm, sessionId, mapId, Dtos.removeNote(other)));
            gone(watch, EventType.NOTE_REMOVED, other);
            publish(move(crate, FAR, true));
            gone(watch, EventType.OBJECT_REMOVED, crate);
            publish(update(chest, false));
            gone(watch, EventType.OBJECT_REMOVED, chest);
            publish(objects.removeObject(gm, sessionId, mapId, Dtos.removeObject(barrel)));
            gone(watch, EventType.OBJECT_REMOVED, barrel);
            publish(walls.removeWall(gm, sessionId, mapId, new WallIdCommand(wall)));
            gone(watch, EventType.WALL_REMOVED, wall);
            publish(floors.updateFloor(gm, sessionId, mapId, floor(floor, FAR)));
            gone(watch, EventType.FLOOR_REMOVED, floor);
            publish(floors.removeFloor(gm, sessionId, mapId, new RemoveFloorCommand(rug, null)));
            gone(watch, EventType.FLOOR_REMOVED, rug);
            publish(drawings.moveStrokes(gm, sessionId, mapId, new MoveStrokesCommand(List.of(drawing), FAR, FAR)));
            gone(watch, EventType.STROKE_ERASED, drawing);
            publish(drawings.eraseStroke(gm, sessionId, mapId, new EraseStrokeCommand(sketch, null)));
            gone(watch, EventType.STROKE_ERASED, sketch);
            draw(NEAR);
            publish(drawings.clearStrokes(gm, sessionId, mapId, null));
            assertThat(watch.payloads().getLast()).contains(EventType.STROKES_CLEARED.name());
        }
    }

    /** That the last the players got is that the thing is gone. */
    private static void gone(BrokerMessageRecorder.Watch watch, EventType type, UUID id) {
        assertThat(watch.payloads().getLast()).contains(type.name(), id.toString());
    }

    @Test
    void aWallCutWhereTheySeeItIsReplacedByItsPieces() {
        UUID wall = wall(NEAR);
        explore();

        try (BrokerMessageRecorder.Watch watch = broker.watch(BoardEventPublisher.playersTopic(sessionId))) {
            publish(walls.addWall(gm, sessionId, mapId,
                    Dtos.addWall(NEAR + 35, NEAR, NEAR + 105, NEAR, WallKind.DOOR)));

            assertThat(watch.payloads()).anySatisfy(p -> assertThat(p).contains("WALL_REMOVED", wall.toString()));
        }
    }

    @Test
    void anObjectDraggedThroughWhereTheySeeGoesForThem_wherePutDownOrLeft() {
        UUID crate = object(FAR, true);
        explore();

        try (BrokerMessageRecorder.Watch watch = broker.watch(BoardEventPublisher.playersTopic(sessionId))) {
            publish(move(crate, NEAR, false));
            publish(move(crate, FAR + 70, false));
            assertThat(watch.payloads()).singleElement().satisfies(p -> assertThat(p).contains("OBJECT_MOVED"));
            publish(move(crate, FAR + 70, true));
            assertThat(watch.payloads()).hasSize(2);
            gone(watch, EventType.OBJECT_REMOVED, crate);

            publish(move(crate, NEAR, false));
            publish(positions.settled(sessionId, mapId, StoredPositions.Kind.OBJECT, crate)); // the drag was left
            assertThat(watch.payloads()).hasSize(4);
            gone(watch, EventType.OBJECT_REMOVED, crate);
        }
    }

    @Test
    void whatADragShowedIsForgottenWithTheCampaign() {
        UUID crate = object(FAR, true);
        explore();
        publish(move(crate, NEAR, false));
        BoardEvent end = BoardEvent.objectRemoved(mapId, crate);
        assertThat(shownDrags.before(end).playersKnew()).isTrue();

        publish(move(crate, NEAR, false));
        sessions.deleteCampaign(sessionId);

        assertThat(shownDrags.before(end).playersKnew()).isFalse();
    }
}
