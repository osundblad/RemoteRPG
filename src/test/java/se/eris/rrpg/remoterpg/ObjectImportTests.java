package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.ImageDto;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.ObjectImportService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

/** Objects archives from the object generator page, imported onto a map (see USAGE.md). */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class ObjectImportTests {

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    ObjectImportService imports;
    @Autowired
    MapObjectRepository objects;
    @Autowired
    StoredImageRepository images;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;

    @BeforeEach
    void setUp() {
        SessionInfo gmInfo = sessions.create(new CreateSessionRequest("Imports", "GM"));
        sessionId = gmInfo.sessionId();
        gm = new ParticipantPrincipal(gmInfo.participantId(), sessionId, Role.GM);
        mapId = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
        SessionInfo p = members.join(new JoinSessionRequest(gmInfo.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(p.participantId(), sessionId, Role.PLAYER);
    }

    private static byte[] zip(Map<String, byte[]> files) {
        return ObjectsArchives.zip(files);
    }

    private static byte[] objectsArchive(String objectsJson, String... images) {
        return ObjectsArchives.of(objectsJson, images);
    }

    private List<BoardEvent> importArchive(ParticipantPrincipal actor, byte[] archive) {
        return imports.importObjects(actor, sessionId, mapId, "Forest.objects.zip",
                new ByteArrayInputStream(archive), 700, 700, false);
    }

    private List<MapObject> onMap() {
        return objects.findByMapIdOrderByStackOrderAscCreatedAtAsc(mapId);
    }

    private static HttpStatus status(Throwable e) {
        return HttpStatus.valueOf(((ResponseStatusException) e).getStatusCode().value());
    }

    /** The same objects as MIXED in the page's placement-areas.spec.ts, which must reckon the same size. */
    @Test
    void laysOutABlockAsLargeAsThePageReckons() {
        imports.importObjects(gm, sessionId, mapId, "Mixed.objects.zip", new ByteArrayInputStream(objectsArchive("""
                [{"name":"A","width":5,"height":2},{"name":"B","width":6.5,"height":3},{"name":"C","width":1,"height":1},
                 {"name":"D","width":14,"height":1.5},{"name":"E","width":2,"height":4}]""")), 700, 1400, true);

        List<MapObject> placed = onMap();
        assertThat(placed.stream().mapToDouble(o -> o.getX() - o.getWidth() * 35).min().orElseThrow()).isEqualTo(700);
        assertThat(placed.stream().mapToDouble(o -> o.getX() + o.getWidth() * 35).max().orElseThrow())
                .isEqualTo(700 + 14 * 70);
        assertThat(placed.stream().mapToDouble(o -> o.getY() + o.getHeight() * 35).max().orElseThrow())
                .isEqualTo(1400 + (3 + 1 + 1.5 + 4 + 3 * 0.5) * 70);
    }

    @Test
    void placesEachObjectHiddenWithWhatItDescribes_andItsImagesInTheLibrary() throws IOException {
        byte[] archive = objectsArchive("""
                [{"name":"Oak","width":3,"round":true,"image":"images/Oak.png","blocksVision":true},
                 {"name":"Oak","width":3,"round":true,"image":"images/Oak.png"},
                 {"name":"Pond","description":"Cold *water*","width":4,"height":2.5,"image":"images/Pond.png",
                  "opacity":0.8},
                 {"name":"Darkness","width":4,"round":true,"color":"#000000","opacity":0.6,"visionLimit":0}]""",
                "images/Oak.png", "images/Pond.png");

        List<BoardEvent> events = importArchive(gm, archive);

        assertThat(events).hasSize(4);
        List<MapObject> placed = onMap();
        assertThat(placed).extracting(MapObject::getName, MapObject::getWidth, MapObject::getHeight,
                        MapObject::isRound, MapObject::isRevealed, MapObject::isBlocksVision)
                .containsExactly(
                        tuple("Oak", 3.0, 3.0, true, false, true),
                        tuple("Oak", 3.0, 3.0, true, false, false),
                        tuple("Pond", 4.0, 2.5, false, false, false),
                        tuple("Darkness", 4.0, 4.0, true, false, false));
        assertThat(placed.get(2).getDescription()).isEqualTo("Cold *water*");
        assertThat(placed.get(2).getOpacity()).isEqualTo(0.8);
        assertThat(placed.get(3).getVisionLimit()).isZero();
        assertThat(placed.get(3).getImageId()).isNull();
        // The same image file is stored once, in a folder named after the archive.
        assertThat(placed.get(0).getImageId()).isEqualTo(placed.get(1).getImageId()).isNotNull();
        List<ImageDto> library = images.describeBySessionIdAndType(sessionId, ImageType.OBJECT);
        assertThat(library).extracting(ImageDto::name, ImageDto::folder)
                .containsExactlyInAnyOrder(tuple("Oak", "Objects/Forest"), tuple("Pond", "Objects/Forest"));
    }

    @Test
    void anObjectGetsItsOverheadPicture_aHouseItsRoofOverItsInsideAndATreeOnlyItsCrown() throws IOException {
        byte[] archive = objectsArchive("""
                [{"name":"House","width":4,"height":3,"image":"images/Inside.png","overheadImage":"images/Roof.png"},
                 {"name":"Oak","width":3,"round":true,"overheadImage":"images/Oak.png"}]""",
                "images/Inside.png", "images/Roof.png", "images/Oak.png");

        List<BoardEvent> events = importArchive(gm, archive);

        assertThat(events).extracting(e -> e.object().overheadImageId()).doesNotContainNull();
        List<MapObject> placed = onMap();
        assertThat(placed.get(0).getImageId()).isNotNull().isNotEqualTo(placed.get(0).getOverheadImageId());
        assertThat(placed.get(1).getImageId()).isNull();
        Map<UUID, String> names = new HashMap<>();
        images.describeBySessionIdAndType(sessionId, ImageType.OBJECT).forEach(i -> names.put(i.id(), i.name()));
        assertThat(names.get(placed.get(0).getOverheadImageId())).isEqualTo("Roof");
        assertThat(names.get(placed.get(1).getOverheadImageId())).isEqualTo("Oak");
        assertThatThrownBy(() -> importArchive(gm, objectsArchive(
                "[{\"name\":\"A\",\"width\":1,\"overheadImage\":\"images/Gone.png\"}]")))
                .hasMessageContaining("no image \"images/Gone.png\"");
    }

    @Test
    void laysTheObjectsOutInRowsAroundThePointWithoutOverlapping() throws IOException {
        importArchive(gm, objectsArchive("""
                [{"name":"A","width":5},{"name":"B","width":5},{"name":"C","width":5}]"""));

        List<MapObject> placed = onMap();
        // Two fit in a row of 12 squares, the third starts a new one; the block is centred on (700, 700).
        assertThat(placed).extracting(MapObject::getX, MapObject::getY).containsExactly(
                tuple(700 - 2.75 * 70, 700 - 2.75 * 70),
                tuple(700 + 2.75 * 70, 700 - 2.75 * 70),
                tuple(700.0, 700 + 2.75 * 70));
    }

    @Test
    void laysTheObjectsOutFromTheCornerOfThePlacementArea() throws IOException {
        byte[] archive = objectsArchive("""
                [{"name":"A","width":5},{"name":"B","width":5},{"name":"C","width":5}]""");

        imports.importObjects(gm, sessionId, mapId, "Forest.objects.zip", new ByteArrayInputStream(archive), 140, 70,
                true);

        // (140, 70) is the block's top left corner: each row starts there, the first at the top.
        assertThat(onMap()).extracting(MapObject::getX, MapObject::getY).containsExactly(
                tuple(140 + 2.5 * 70, 70 + 2.5 * 70),
                tuple(140 + 8 * 70.0, 70 + 2.5 * 70),
                tuple(140 + 2.5 * 70, 70 + 8 * 70.0));
    }

    @Test
    void keepsObjectsLaidOutAtTheEdgeOfTheBoardOnIt() throws IOException {
        // Every board position is within ±100 000 pixels; objects laid out round a spot on that edge stay inside.
        double edge = 100_000;
        byte[] archive = objectsArchive("[{\"name\":\"A\",\"width\":4},{\"name\":\"B\",\"width\":4}]");

        imports.importObjects(gm, sessionId, mapId, "Edge.objects.zip", new ByteArrayInputStream(archive), edge, -edge,
                false);

        assertThat(onMap()).hasSize(2).allSatisfy(o -> {
            assertThat(Math.abs(o.getX())).isLessThanOrEqualTo(edge);
            assertThat(Math.abs(o.getY())).isLessThanOrEqualTo(edge);
        });
    }

    @Nested
    class Refused {

        @Test
        void forAPlayer() throws IOException {
            byte[] archive = objectsArchive("[{\"name\":\"A\",\"width\":1}]");

            assertThatThrownBy(() -> importArchive(player, archive))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        }

        @Test
        void allOrNothing_whenAnObjectBreaksTheRules() throws IOException {
            byte[] archive = objectsArchive("[{\"name\":\"Fine\",\"width\":1},{\"name\":\"Huge\",\"width\":500}]");

            assertThatThrownBy(() -> importArchive(gm, archive))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
            assertThat(onMap()).isEmpty();
        }

        @Test
        void whenAnImageIsMissingOrNoImage() throws IOException {
            assertThatThrownBy(() -> importArchive(gm, objectsArchive(
                    "[{\"name\":\"A\",\"width\":1,\"image\":\"images/Gone.png\"}]")))
                    .hasMessageContaining("no image \"images/Gone.png\"");

            Map<String, byte[]> notAnImage = new LinkedHashMap<>();
            notAnImage.put("objects.json", ("{\"format\":\"rrpg-objects\",\"objects\":"
                    + "[{\"name\":\"A\",\"width\":1,\"image\":\"a.txt\"}]}").getBytes(StandardCharsets.UTF_8));
            notAnImage.put("a.txt", "hello".getBytes(StandardCharsets.UTF_8));
            assertThatThrownBy(() -> importArchive(gm, zip(notAnImage))).hasMessageContaining("is not a PNG");
            assertThat(onMap()).isEmpty();
        }

        /** As every other way in, as a thumbnail could not be made of a larger one (see Thumbnails). */
        @Test
        void whenAnImageIsLargerThanAnyImageMayBe() throws IOException {
            Map<String, byte[]> vast = new LinkedHashMap<>();
            vast.put("objects.json", ("{\"format\":\"rrpg-objects\",\"objects\":"
                    + "[{\"name\":\"A\",\"width\":1,\"image\":\"vast.png\"}]}").getBytes(StandardCharsets.UTF_8));
            vast.put("vast.png", TestImages.pngOfSize(ImageService.MAX_SIDE + 1, 100));

            assertThatThrownBy(() -> importArchive(gm, zip(vast)))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST))
                    .hasMessageContaining("\"vast.png\" may be at most " + ImageService.MAX_SIDE + " pixels");
            assertThat(onMap()).isEmpty();
        }

        @Test
        void whenAnObjectIsEmpty() throws IOException {
            assertThatThrownBy(() -> importArchive(gm, objectsArchive("[{\"name\":\"A\",\"width\":1},null]")))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST))
                    .hasMessageContaining("an empty object");
            assertThat(onMap()).isEmpty();
        }

        @Test
        void whenItIsNoObjectsArchive() throws IOException {
            assertThatThrownBy(() -> importArchive(gm, zip(Map.of("a.png", ObjectsArchives.PNG))))
                    .hasMessageContaining("has no objects.json");
            assertThatThrownBy(() -> importArchive(gm, "not a zip".getBytes(StandardCharsets.UTF_8)))
                    .hasMessageContaining("not a valid ZIP");
            assertThatThrownBy(() -> importArchive(gm, zip(Map.of("objects.json",
                    "{\"format\":\"something else\",\"objects\":[]}".getBytes(StandardCharsets.UTF_8)))))
                    .hasMessageContaining("lists no objects");
        }
    }
}
