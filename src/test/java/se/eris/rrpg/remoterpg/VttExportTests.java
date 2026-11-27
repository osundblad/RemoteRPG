package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddObjectCommand;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.LightSettings;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.ResizeMapCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.UpdateObjectCommand;
import se.eris.rrpg.remoterpg.dto.VttDocument;
import se.eris.rrpg.remoterpg.dto.VttDocument.Point;
import se.eris.rrpg.remoterpg.dto.VttImported;
import se.eris.rrpg.remoterpg.repository.WallRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.ObjectCommands;
import se.eris.rrpg.remoterpg.service.ObjectImportService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.VttExportService;
import se.eris.rrpg.remoterpg.service.VttImportService;
import se.eris.rrpg.remoterpg.service.VttImportService.Options;
import se.eris.rrpg.remoterpg.service.WallCommands;
import se.eris.rrpg.remoterpg.web.MapFileController;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

import java.io.ByteArrayInputStream;
import java.util.Base64;
import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** A map for a Universal VTT file, and back again. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class VttExportTests {

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    VttExportService exports;
    @Autowired
    VttImportService imports;
    @Autowired
    MapService maps;
    @Autowired
    WallCommands wallCommands;
    @Autowired
    WallRepository walls;
    @Autowired
    ObjectCommands objects;
    @Autowired
    ObjectImportService objectImports;
    @Autowired
    ImageService images;
    @Autowired
    MapFileController controller;

    private final ObjectMapper json = new ObjectMapper();

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;

    @BeforeEach
    void setUp() {
        SessionInfo info = sessions.create(new CreateSessionRequest("Dungeon", "GM"));
        sessionId = info.sessionId();
        gm = new ParticipantPrincipal(info.participantId(), sessionId, Role.GM);
        SessionInfo joined = members.join(new JoinSessionRequest(info.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(joined.participantId(), sessionId, Role.PLAYER);
        mapId = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
        maps.setImage(gm, sessionId, mapId, TestImages.storeBackground(images, gm, sessionId), 700, 455);
    }

    private void wall(double x1, double y1, double x2, double y2, WallKind kind) {
        wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(x1 * 70, y1 * 70, x2 * 70, y2 * 70, kind, null));
    }

    private UUID object(String name, boolean revealed, boolean blocks, Integer darkness) {
        UUID id = objects.addObject(gm, sessionId, mapId,
                new AddObjectCommand(name, null, 350, 210, 2, 1, false, null, null)).object().id();
        objects.updateObject(gm, sessionId, mapId, new UpdateObjectCommand(id, name, null, 2, 1, false, revealed, blocks,
                false, null, null, darkness, null, null, null));
        return id;
    }

    private static final Light TORCH = new Light(3.5, "#ffcc88", 0.8, false, true);

    private void shine(UUID id, Light light) {
        objects.updateObject(gm, sessionId, mapId, new UpdateObjectCommand(id, "Lamp", null, 2, 1, false, false, false,
                false, null, null, null, null, null, null, light));
    }

    @Test
    void aMapThatIsNotDarkIsLightEverywhere() {
        assertThat(export(false).environment()).isEqualTo(new VttDocument.Environment(false, "ffffffff"));
        assertThat(export(false).lights()).isEmpty();
    }

    private VttDocument export(boolean hidden) {
        return exports.export(gm, sessionId, mapId, hidden);
    }

    private static List<Point> points(double... places) {
        return IntStream.range(0, places.length / 2)
                .mapToObj(i -> new Point(places[2 * i], places[2 * i + 1])).toList();
    }

    @Test
    void theMapIsInWholeSquares_itsWallsJoined() {
        wall(1, 1, 4, 1, WallKind.WALL);
        wall(4, 3, 4, 1, WallKind.WALL);

        VttDocument vtt = export(false);

        assertThat(vtt.format()).isEqualTo(0.3);
        assertThat(vtt.resolution().size()).isEqualTo(new Point(10, 7));
        assertThat(vtt.lineOfSight()).singleElement().satisfies(line ->
                assertThat(line).containsExactlyElementsOf(points(1, 1, 4, 1, 4, 3)));
        assertThat(vtt.portals()).isEmpty();
    }

    @Test
    void doorsAreClosed_windowsAreNot_andASecretDoorIsAWall() {
        wall(1, 1, 2, 1, WallKind.DOOR);
        wall(3, 1, 3, 2, WallKind.WINDOW);
        wall(5, 1, 6, 1, WallKind.SECRET_DOOR);

        VttDocument vtt = export(true);

        assertThat(vtt.portals()).hasSize(2);
        assertThat(vtt.portals().getFirst().closed()).isTrue();
        assertThat(vtt.portals().getFirst().position()).isEqualTo(new Point(1.5, 1));
        assertThat(vtt.portals().get(1).closed()).isFalse();
        assertThat(vtt.portals().get(1).rotation()).isEqualTo(Math.PI / 2);
        assertThat(vtt.lineOfSight()).containsExactly(points(5, 1, 6, 1));
    }

    @Test
    void placesAreFromTheBoardsCorner_whereverItIs() {
        wall(1, 1, 2, 1, WallKind.WALL);
        maps.resizeMap(gm, sessionId, mapId, new ResizeMapCommand(2, 3, 0, 0));

        assertThat(export(false).lineOfSight()).containsExactly(points(3, 4, 4, 4));
    }

    @Test
    void whatBlocksTheViewIsAnOutline_butNotDarkness_andHiddenObjectsOnlyIfAskedFor() {
        object("Pillar", true, true, null);
        object("Table", true, false, null);
        object("Dark", true, true, 1);
        object("Hidden", false, true, null);
        objectImports.importObjects(gm, sessionId, mapId, "House.zip", new ByteArrayInputStream(ObjectsArchives.of(
                "[{\"name\":\"House\",\"width\":4,\"height\":3,\"walls\":"
                        + "[{\"x1\":-2,\"y1\":-1.5,\"x2\":2,\"y2\":-1.5,\"kind\":\"WALL\"}]}]")), 350, 210, false);

        assertThat(export(false).objectsLineOfSight()).containsExactly(points(4, 2.5, 6, 2.5, 6, 3.5, 4, 3.5, 4, 2.5));
        assertThat(export(false).lineOfSight()).isEmpty();
        assertThat(export(true).objectsLineOfSight()).hasSize(2);
        assertThat(export(true).lineOfSight()).hasSize(1);
    }

    @Test
    void theFileComesBackWithTheSameWallsDoorsAndWindows() {
        wall(1, 1, 4, 1, WallKind.WALL);
        wall(4, 1, 4, 3, WallKind.WALL);
        wall(4, 1, 6, 1.5, WallKind.WALL);
        wall(1, 3, 2, 3, WallKind.DOOR);
        wall(2, 3, 3, 3, WallKind.WINDOW);
        shine(object("Torch", false, false, null), TORCH);
        shine(object("Out", true, false, null), new Light(3, "#ffffff", 1, true, false));
        maps.setLight(gm, sessionId, mapId, new LightSettings(true, "#101010", true));
        ObjectNode file = json.valueToTree(controller.exportVtt(sessionId, mapId, false, gm));
        ((ObjectNode) file.get("resolution")).put("pixels_per_grid", 100);
        file.put("image", Base64.getEncoder().encodeToString(TestImages.pngOfSize(1000, 700)));
        UUID copy = maps.addMap(gm, sessionId, new AddMapCommand("Copy")).map().id();

        VttImported imported = imports.importMap(gm, sessionId, copy, "copy.dd2vtt",
                new ByteArrayInputStream(json.writeValueAsBytes(file)), new Options(true, false, null)).imported();

        assertThat(imported).isEqualTo(new VttImported(3, 0, 1, 1, 1, 0));
        MapBoardDto map = snapshots.snapshot(gm, sessionId).maps().stream().filter(m -> m.id().equals(copy)).findFirst()
                .orElseThrow();
        assertThat(map.dark()).isTrue();
        assertThat(map.ambientLight()).isEqualTo("#101010");
        assertThat(map.bakedLighting()).isTrue();
        assertThat(map.objects()).singleElement().extracting(MapObjectDto::light).isEqualTo(TORCH);
        assertThat(places(copy)).containsExactlyInAnyOrderElementsOf(places(mapId));
    }

    /** A pillar, a table turned, and a rock of a shape no object has, as imported: hidden, as the picture shows them. */
    @Test
    void importedObstaclesComeBackTheSame_thoughTheyAreHidden() {
        ObjectNode file = json.valueToTree(controller.exportVtt(sessionId, mapId, false, gm));
        ((ObjectNode) file.get("resolution")).put("pixels_per_grid", 100);
        file.put("image", Base64.getEncoder().encodeToString(TestImages.pngOfSize(1000, 700)));
        file.set("objects_line_of_sight", json.readTree("""
                [[{"x":1,"y":1},{"x":2,"y":0.5},{"x":2.25,"y":1},{"x":1.25,"y":1.5},{"x":1,"y":1}],
                 [{"x":5.5,"y":1},{"x":5.354,"y":1.354},{"x":5,"y":1.5},{"x":4.646,"y":1.354},{"x":4.5,"y":1},
                  {"x":4.646,"y":0.646},{"x":5,"y":0.5},{"x":5.354,"y":0.646},{"x":5.5,"y":1}],
                 [{"x":7,"y":1},{"x":8,"y":1},{"x":8,"y":2},{"x":7,"y":1}]]"""));
        Options options = new Options(true, false, null);
        UUID first = maps.addMap(gm, sessionId, new AddMapCommand("First")).map().id();
        imports.importMap(gm, sessionId, first, "a.dd2vtt", new ByteArrayInputStream(json.writeValueAsBytes(file)), options);

        VttDocument document = exports.export(gm, sessionId, first, false);
        assertThat(document.objectsLineOfSight()).hasSize(2);
        assertThat(document.lineOfSight()).hasSize(1); // the rock's walls
        ObjectNode again = json.valueToTree(document);
        ((ObjectNode) again.get("resolution")).put("pixels_per_grid", 100);
        again.set("image", file.get("image"));
        UUID second = maps.addMap(gm, sessionId, new AddMapCommand("Second")).map().id();
        imports.importMap(gm, sessionId, second, "b.dd2vtt", new ByteArrayInputStream(json.writeValueAsBytes(again)), options);

        assertThat(blockers(first)).hasSize(2);
        assertThat(blockers(second)).usingRecursiveFieldByFieldElementComparatorIgnoringFields("id", "stackOrder")
                .containsExactlyElementsOf(blockers(first));
        assertThat(walls.findByMapIdOrderByCreatedAt(second)).hasSize(3);
    }

    private List<MapObjectDto> blockers(UUID map) {
        return snapshots.snapshot(gm, sessionId).maps().stream().filter(m -> m.id().equals(map)).findFirst()
                .orElseThrow().objects().stream().filter(MapObjectDto::blocksVision).toList();
    }

    /** The map's walls by kind and place, whichever way they were drawn. */
    private List<String> places(UUID map) {
        return walls.findByMapIdOrderByCreatedAt(map).stream().map(VttExportTests::place).toList();
    }

    private static String place(Wall w) {
        String a = w.getX1() + "," + w.getY1();
        String b = w.getX2() + "," + w.getY2();
        return w.getKind() + " " + (a.compareTo(b) < 0 ? a + " " + b : b + " " + a);
    }

    @Test
    void onlyTheGmExports_aMapOfTheCampaign() {
        assertThatThrownBy(() -> exports.export(player, sessionId, mapId, false))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> exports.export(gm, sessionId, UUID.randomUUID(), false))
                .hasMessageContaining("Map not found");
    }
}
