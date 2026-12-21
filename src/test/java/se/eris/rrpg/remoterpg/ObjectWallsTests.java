package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.mock.web.MockMultipartFile;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.dto.AddedDto;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallCap;
import se.eris.rrpg.remoterpg.domain.WallCap;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.domain.WallThickness;
import se.eris.rrpg.remoterpg.store.PlayState;
import se.eris.rrpg.remoterpg.dto.AddWallsCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.DuplicateObjectCommand;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.EraseWallPartsCommand;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.MoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.RemoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;
import se.eris.rrpg.remoterpg.repository.WallRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.ObjectCommands;
import se.eris.rrpg.remoterpg.service.ObjectImportService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.UndoService;
import se.eris.rrpg.remoterpg.service.WallCommands;
import se.eris.rrpg.remoterpg.web.MapFileController;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * Walls that belong to an object, such as a house's walls, door and windows from the object generator: placed with it
 * on import, and moved, turned, resized, duplicated, deleted and put back with it.
 */
@ApplicationTest
class ObjectWallsTests {

    /**
     * A house 4 by 3 squares: its back wall along the top, a closed door and an open window in its front wall, in
     * squares from its centre.
     */
    private static final String HOUSE = """
            [{"name":"House","width":4,"height":3,"walls":[
              {"x1":-2,"y1":-1.5,"x2":2,"y2":-1.5,"kind":"WALL"},
              {"x1":-0.5,"y1":1.5,"x2":0.5,"y2":1.5,"kind":"DOOR"},
              {"x1":1,"y1":1.5,"x2":1.5,"y2":1.5,"kind":"WINDOW","open":true}]}]""";

    @Autowired
    SessionService sessions;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    ObjectImportService imports;
    @Autowired
    MapFileController controller;
    @Autowired
    ObjectCommands objectCommands;
    @Autowired
    WallCommands wallCommands;
    @Autowired
    UndoService undoService;
    @Autowired
    ArchiveService archives;
    @Autowired
    MapObjectRepository objects;
    @Autowired
    WallRepository walls;
    @Autowired
    PlayState state;
    @Autowired
    MapService maps;

    ParticipantPrincipal gm;
    UUID sessionId;
    UUID mapId;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, snapshots, "Village");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        mapId = campaign.mapId();
    }

    private List<BoardEvent> importHouse(String json) {
        return imports.importObjects(gm, sessionId, mapId, "Village.objects.zip",
                new ByteArrayInputStream(ObjectsArchives.of(json)), 700, 700, false);
    }

    private MapObject house() {
        return objects.findByMapIdOrderByStackOrderAscCreatedAtAsc(mapId).getFirst();
    }

    /**
     * The object's walls, each as kind, x1, y1, x2, y2, whether open, in the order of their kinds. The walls an import
     * or a copy makes are made in one instant, so the repository's order (by when they were made, then by their
     * random ids) puts them in any order; nothing in the app goes by it. The house has one wall of each kind.
     */
    private List<Object[]> wallsOf(UUID objectId) {
        return walls.findByObjectIdOrderByCreatedAt(objectId).stream()
                .sorted(Comparator.comparing(Wall::getKind))
                .map(w -> new Object[]{w.getKind(), w.getX1(), w.getY1(), w.getX2(), w.getY2(), w.isDoorOpen()})
                .toList();
    }

    /** The house's back wall: its one wall of the kind WALL. */
    private Wall backWall(UUID houseId) {
        return walls.findByObjectIdOrderByCreatedAt(houseId).stream()
                .filter(w -> w.getKind() == WallKind.WALL)
                .findFirst().orElseThrow();
    }

    @Test
    void importedWallsBelongToTheirObject_whereItWasPlaced() {
        List<BoardEvent> events = importHouse(HOUSE);

        MapObject house = house();
        double x = house.getX();
        double y = house.getY();
        assertThat(events).extracting(BoardEvent::type).containsExactly(EventType.OBJECT_ADDED,
                EventType.WALL_ADDED, EventType.WALL_ADDED, EventType.WALL_ADDED);
        assertThat(wallsOf(house.getId())).containsExactly(
                new Object[]{WallKind.WALL, x - 140, y - 105, x + 140, y - 105, false},
                new Object[]{WallKind.DOOR, x - 35, y + 105, x + 35, y + 105, false},
                new Object[]{WallKind.WINDOW, x + 70, y + 105, x + 105, y + 105, true});
        assertThat(walls.findByMapIdOrderByCreatedAt(mapId)).hasSize(3);
    }

    @Test
    void importedWallsAreDrawnAsTheirObjectSays_thinRoundEndedInTheDefaultColorWithout() {
        importHouse("""
                [{"name":"House","width":4,"height":3,"walls":[
                  {"x1":-2,"y1":-1.5,"x2":2,"y2":-1.5,"kind":"WALL","color":"#000000","thickness":"MEDIUM",
                   "cap":"SQUARE"},
                  {"x1":-0.5,"y1":1.5,"x2":0.5,"y2":1.5,"kind":"DOOR","color":"#AABBCC"},
                  {"x1":1,"y1":1.5,"x2":1.5,"y2":1.5,"kind":"WINDOW"}]}]""");

        assertThat(walls.findByObjectIdOrderByCreatedAt(house().getId()))
                .extracting(Wall::getKind, Wall::getColor, Wall::getThickness, Wall::getCap)
                .containsExactlyInAnyOrder(
                        tuple(WallKind.WALL, "#000000", WallThickness.MEDIUM, WallCap.SQUARE),
                        tuple(WallKind.DOOR, "#aabbcc", WallThickness.THIN, WallCap.ROUND),
                        tuple(WallKind.WINDOW, null, WallThickness.THIN, WallCap.ROUND));
    }

    @Test
    void theImportAnswersHowManyObjectsWereAddedWithTheirIdsAndPlaces_notCountingTheirWalls() throws IOException {
        MockMultipartFile file = new MockMultipartFile("file", "Village.objects.zip", "application/zip",
                ObjectsArchives.of(HOUSE));

        MapFileController.ObjectsImported imported = controller.importObjects(sessionId, mapId, file, 700, 700, true,
                gm);
        assertThat(imported.added()).isEqualTo(1);
        assertThat(imported.objects()).containsExactlyElementsOf(
                objects.findByMapIdOrderByStackOrderAscCreatedAtAsc(mapId).stream()
                        .map(o -> new AddedDto.Thing(o.getId(), o.getX(), o.getY())).toList());
        assertThat(walls.findByMapIdOrderByCreatedAt(mapId)).hasSize(3);
    }

    @Test
    void wallsFollowTheObjectMovedAndTurned_butNotWhileItIsDragged() {
        importHouse(HOUSE);
        MapObject house = house();
        List<Object[]> before = wallsOf(house.getId());

        objectCommands.moveObject(gm, sessionId, mapId, new MoveObjectCommand(house.getId(), 900, 600, 0, false));
        assertThat(wallsOf(house.getId())).containsExactlyElementsOf(before);

        List<BoardEvent> events = objectCommands.moveObject(gm, sessionId, mapId,
                new MoveObjectCommand(house.getId(), 1000, 500, 90, true));

        assertThat(events).extracting(BoardEvent::type).containsExactly(EventType.OBJECT_MOVED,
                EventType.WALL_UPDATED, EventType.WALL_UPDATED, EventType.WALL_UPDATED);
        // A quarter turn clockwise: the back wall runs down the left side, the front wall down the right.
        assertThat(wallsOf(house.getId())).containsExactly(
                new Object[]{WallKind.WALL, 1105.0, 360.0, 1105.0, 640.0, false},
                new Object[]{WallKind.DOOR, 895.0, 465.0, 895.0, 535.0, false},
                new Object[]{WallKind.WINDOW, 895.0, 570.0, 895.0, 605.0, true});
    }

    @Test
    void wallsStretchWithTheObjectResized() {
        importHouse(HOUSE);
        MapObject house = house();
        double x = house.getX();
        double y = house.getY();

        List<BoardEvent> events = objectCommands.updateObject(gm, sessionId, mapId, Dtos.updateObject(
                house.getId(), "House", null, 8, 3, false, false, false, false, null, null, null, null, null, null));

        assertThat(events).extracting(BoardEvent::type).containsExactly(EventType.OBJECT_UPDATED,
                EventType.WALL_UPDATED, EventType.WALL_UPDATED, EventType.WALL_UPDATED);
        assertThat(wallsOf(house.getId()).getFirst())
                .containsExactly(WallKind.WALL, x - 280, y - 105, x + 280, y - 105, false);
        // Renaming it leaves the walls alone.
        assertThat(objectCommands.updateObject(gm, sessionId, mapId, Dtos.updateObject(house.getId(), "Inn",
                null, 8, 3, false, false, false, false, null, null, null, null, null, null))).hasSize(1);
    }

    @Test
    void aDuplicateGetsWallsOfItsOwn_oneSquareFurtherOn() {
        importHouse(HOUSE);
        MapObject house = house();

        List<BoardEvent> events = objectCommands.duplicateObject(gm, sessionId, mapId,
                new DuplicateObjectCommand(house.getId(), null));

        UUID copy = events.getFirst().object().id();
        assertThat(events).extracting(BoardEvent::type).containsExactly(EventType.OBJECT_ADDED,
                EventType.WALL_ADDED, EventType.WALL_ADDED, EventType.WALL_ADDED);
        assertThat(wallsOf(copy)).containsExactlyElementsOf(wallsOf(house.getId()).stream()
                .map(w -> new Object[]{w[0], (double) w[1] + 70, (double) w[2] + 70, (double) w[3] + 70,
                        (double) w[4] + 70, w[5]})
                .toList());
        assertThat(walls.findByMapIdOrderByCreatedAt(mapId)).hasSize(6);
    }

    @Test
    void aCopyPastedAtAPlaceHasItsCentreThere_withWallsOfItsOwnAsOnTheOriginal() {
        importHouse(HOUSE);
        MapObject house = house();
        UUID copyId = UUID.randomUUID();

        List<BoardEvent> events = objectCommands.duplicateObject(gm, sessionId, mapId,
                new DuplicateObjectCommand(house.getId(), copyId, null, 1400.004, 1050.0));

        assertThat(events.getFirst().object()).extracting(MapObjectDto::id, MapObjectDto::x, MapObjectDto::y)
                .containsExactly(copyId, 1400.0, 1050.0);
        double dx = 1400 - house.getX();
        double dy = 1050 - house.getY();
        assertThat(wallsOf(copyId)).containsExactlyElementsOf(wallsOf(house.getId()).stream()
                .map(w -> new Object[]{w[0], (double) w[1] + dx, (double) w[2] + dy, (double) w[3] + dx,
                        (double) w[4] + dy, w[5]})
                .toList());
    }

    @Test
    void aCopyIsPastedOnAnotherMapOfTheCampaign_withItsWalls_andNeedsBothXAndY() {
        importHouse(HOUSE);
        MapObject house = house();
        UUID cave = maps.addMap(gm, sessionId, new AddMapCommand("Cave")).map().id();
        UUID copyId = UUID.randomUUID();

        objectCommands.duplicateObject(gm, sessionId, cave,
                new DuplicateObjectCommand(house.getId(), copyId, mapId, 700.0, 700.0));

        assertThat(objects.findByMapIdOrderByStackOrderAscCreatedAtAsc(cave)).extracting(MapObject::getId)
                .containsExactly(copyId);
        assertThat(walls.findByMapIdOrderByCreatedAt(cave)).hasSize(3)
                .allSatisfy(w -> assertThat(w.getObjectId()).isEqualTo(copyId));
        assertThat(walls.findByMapIdOrderByCreatedAt(mapId)).hasSize(3);
        assertThatThrownBy(() -> objectCommands.duplicateObject(gm, sessionId, cave,
                new DuplicateObjectCommand(house.getId(), null, mapId, 700.0, null)))
                .hasMessageContaining("Both x and y, or neither");
        // Not from a map of another campaign.
        TestCampaign other = TestCampaign.create(sessions, snapshots, "Elsewhere");
        assertThatThrownBy(() -> objectCommands.duplicateObject(gm, sessionId, cave,
                new DuplicateObjectCommand(house.getId(), null, other.mapId(), null, null)))
                .hasMessageContaining("Map not found");
    }

    @Test
    void aDuplicatesWallsAreAsThickAndEndAlikeAsTheOriginals() {
        importHouse(HOUSE);
        MapObject house = house();
        state.inNewTransaction(() -> {
            Wall back = walls.findByObjectIdOrderByCreatedAt(house.getId()).stream()
                    .filter(w -> w.getKind() == WallKind.WALL).findFirst().orElseThrow();
            back.setThickness(WallThickness.THICK);
            back.setCap(WallCap.SQUARE);
            walls.save(back);
        });

        UUID copy = objectCommands.duplicateObject(gm, sessionId, mapId,
                new DuplicateObjectCommand(house.getId(), null)).getFirst().object().id();

        assertThat(walls.findByObjectIdOrderByCreatedAt(copy)).filteredOn(w -> w.getKind() == WallKind.WALL)
                .extracting(Wall::getThickness, Wall::getCap)
                .containsExactly(tuple(WallThickness.THICK, WallCap.SQUARE));
    }

    @Test
    void deletedWithTheObject_andPutBackWithIt() {
        importHouse(HOUSE);
        MapObject house = house();
        List<UUID> ids = walls.findByObjectIdOrderByCreatedAt(house.getId()).stream().map(Wall::getId).toList();
        UUID undoId = UUID.randomUUID();

        List<BoardEvent> removed = objectCommands.removeObject(gm, sessionId, mapId,
                new RemoveObjectCommand(house.getId(), undoId));

        assertThat(removed).extracting(BoardEvent::type).containsExactly(EventType.OBJECT_REMOVED,
                EventType.WALL_REMOVED, EventType.WALL_REMOVED, EventType.WALL_REMOVED);
        assertThat(walls.findByMapIdOrderByCreatedAt(mapId)).isEmpty();

        undoService.restore(gm, sessionId, new RestoreCommand(undoId));

        assertThat(walls.findByObjectIdOrderByCreatedAt(house.getId())).extracting(Wall::getId)
                .containsExactlyInAnyOrderElementsOf(ids);
        // Back as before, they follow the house again.
        assertThat(objectCommands.moveObject(gm, sessionId, mapId,
                new MoveObjectCommand(house.getId(), 1000, 500, 0, true))).hasSize(4);
    }

    @Test
    void whatIsLeftOfAWallErasedInPartStillBelongsToTheObject() {
        importHouse(HOUSE);
        MapObject house = house();
        Wall back = backWall(house.getId());
        // A wall of the GM's own crosses the back wall a square right of the middle.
        double crossing = house.getX() + 70;
        Wall own = walls.findById(wallCommands.addWall(gm, sessionId, mapId,
                Dtos.addWall(crossing, back.getY1() - 70, crossing, back.getY1() + 70, WallKind.WALL)).getFirst()
                .wall().id()).orElseThrow();

        // Erased left of the crossing, the back wall keeps the stretch right of it.
        wallCommands.eraseWallPiece(gm, sessionId, mapId,
                Dtos.eraseWallPiece(back.getId(), house.getX(), back.getY1()));

        assertThat(walls.findByObjectIdOrderByCreatedAt(house.getId()))
                .extracting(Wall::getKind, Wall::getX1, Wall::getX2)
                .containsExactlyInAnyOrder(
                        tuple(WallKind.DOOR, house.getX() - 35, house.getX() + 35),
                        tuple(WallKind.WINDOW, house.getX() + 70, house.getX() + 105),
                        tuple(WallKind.WALL, crossing, back.getX2()));
        assertThat(walls.findById(own.getId()).orElseThrow().getObjectId()).isNull();
    }

    @Test
    void whatASweepLeavesOfAWallStillBelongsToTheObject() {
        importHouse(HOUSE);
        MapObject house = house();
        Wall back = backWall(house.getId());
        double middle = (back.getX1() + back.getX2()) / 2;

        wallCommands.eraseWallParts(gm, sessionId, mapId, Dtos.eraseWallParts(List.of(
                new EraseWallPartsCommand.Part(back.getId(), List.of(new EraseWallPartsCommand.Span(0, 0.5))))));

        assertThat(walls.findByObjectIdOrderByCreatedAt(house.getId()))
                .filteredOn(w -> w.getKind() == WallKind.WALL)
                .extracting(Wall::getX1, Wall::getX2, Wall::getY1)
                .contains(tuple(middle, back.getX2(), back.getY1()));
    }

    @Test
    void aCampaignArchiveKeepsWhichObjectEachWallBelongsTo() throws IOException {
        importHouse(HOUSE);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        archives.export(sessionId, out);

        SessionInfo copy = archives.importArchive(new ByteArrayInputStream(out.toByteArray()), "Morgan", null);

        UUID copyMap = board(snapshots, new ParticipantPrincipal(copy.participantId(), copy.sessionId(), Role.GM),
                copy.sessionId()).maps().getFirst().id();
        MapObject house = objects.findByMapIdOrderByStackOrderAscCreatedAtAsc(copyMap).getFirst();
        assertThat(walls.findByObjectIdOrderByCreatedAt(house.getId())).hasSize(3);
        assertThat(walls.findByMapIdOrderByCreatedAt(copyMap)).extracting(Wall::getObjectId)
                .containsOnly(house.getId());
    }

    @Nested
    class Refused {

        @Test
        void wallsOutsideTheObject_withoutAKind_tooShort_orInNoColor_andNothingIsPlaced() {
            assertThatThrownBy(() -> importHouse("""
                    [{"name":"Hut","width":2,"walls":[{"x1":-1,"y1":0,"x2":1.5,"y2":0,"kind":"WALL"}]}]"""))
                    .hasMessageContaining("lies outside it");
            assertThatThrownBy(() -> importHouse("""
                    [{"name":"Hut","width":2,"walls":[{"x1":-1,"y1":0,"x2":1,"y2":0}]}]"""))
                    .hasMessageContaining("has no kind");
            assertThatThrownBy(() -> importHouse("""
                    [{"name":"Hut","width":2,"walls":[{"x1":0,"y1":0,"x2":0.001,"y2":0,"kind":"WALL"}]}]"""))
                    .hasMessageContaining("too short");
            assertThatThrownBy(() -> importHouse("""
                    [{"name":"Hut","width":2,"walls":[{"x1":-1,"y1":0,"x2":1,"y2":0,"kind":"WALL","color":"black"}]}]"""))
                    .hasMessageContaining("Wall color of object \"Hut\" must be a hex value like #aabbcc");
            assertThat(objects.findByMapIdOrderByStackOrderAscCreatedAtAsc(mapId)).isEmpty();
            assertThat(walls.findByMapIdOrderByCreatedAt(mapId)).isEmpty();
        }

        @Test
        void wallsAreCheckedBeforeAnyPictureIsStored() {
            // The first object's picture is not in the archive, the second's wall is too short: the wall is found
            // wrong first, as the walls are checked before the pictures are stored.
            assertThatThrownBy(() -> importHouse("""
                    [{"name":"Tree","width":1,"image":"missing.png"},
                     {"name":"Hut","width":2,"walls":[{"x1":0,"y1":0,"x2":0.001,"y2":0,"kind":"WALL"}]}]"""))
                    .hasMessageContaining("too short");
            assertThatThrownBy(() -> importHouse("""
                    [{"name":"Tree","width":1,"image":"missing.png"}]"""))
                    .hasMessageContaining("The archive has no image \"missing.png\"");
        }

        @Test
        void aDuplicatePastTheWallLimit() {
            // The house's 3 walls and 1997 more make the 2000 a map may have.
            importHouse(HOUSE);
            MapObject house = house();
            for (int i = 0; i < 1997; i += 128) {
                wallCommands.addWalls(gm, sessionId, mapId, new AddWallsCommand(
                        IntStream.range(i, Math.min(i + 128, 1997))
                                .mapToObj(n -> Dtos.wallSegment(n * 10, 0, n * 10 + 5, 0))
                                .toList(), WallKind.WALL, null));
            }

            assertThatThrownBy(() -> objectCommands.duplicateObject(gm, sessionId, mapId,
                    new DuplicateObjectCommand(house.getId(), null)))
                    .hasMessageContaining("Too many walls");
            assertThat(objects.findByMapIdOrderByStackOrderAscCreatedAtAsc(mapId)).hasSize(1);
        }
    }
}
