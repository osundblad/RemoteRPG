package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.DrawingCommands;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.WallCommands;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.stream.Stream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.params.provider.Arguments.arguments;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * What a campaign archive may not hold: each part of it is checked as the board's own commands check it, so an
 * archive made by hand (or by a newer version) cannot bring in what the board would refuse, and a refused archive
 * makes no campaign.
 */
@ApplicationTest
class ArchiveImportLimitsTests {

    /** The archive of {@link #setUp()}'s campaign, made once: every case changes a copy of it. */
    private static Map<String, byte[]> exported;

    @Autowired
    SessionService sessions;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    ArchiveService archives;
    @Autowired
    ImageService images;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    WallCommands wallCommands;
    @Autowired
    DrawingCommands drawingCommands;
    @Autowired
    GameSessionRepository sessionRepository;

    private final ObjectMapper json = new ObjectMapper();

    ParticipantPrincipal gm;
    UUID sessionId;

    @BeforeEach
    void setUp() throws IOException {
        SessionInfo info = sessions.create(new CreateSessionRequest("Archive limits", "Morgan"), null);
        sessionId = info.sessionId();
        gm = new ParticipantPrincipal(info.participantId(), sessionId, Role.GM);
        if (exported == null) {
            UUID mapId = board(snapshots, gm, sessionId).maps().getFirst().id();
            UUID picture = images.store(gm, sessionId, TestImages.png("Goblin.png"), ImageType.TOKEN);
            tokenCommands.addToken(gm, sessionId, mapId,
                    Dtos.addToken(TokenType.NPC, "Goblin", null, 600, 300, "#00ff00", null, picture));
            wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(0, 0, 210, 0, WallKind.WALL, null));
            drawingCommands.addStroke(gm, sessionId, mapId,
                    Dtos.addStroke("#123456", 3, List.of(10.0, 10.0, 50.0, 60.0)));
            exported = unzip(export(sessionId));
        }
    }

    private byte[] export(UUID session) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        archives.export(session, out);
        return out.toByteArray();
    }

    /** The archive with its campaign file changed by {@code change}. */
    private byte[] changed(Consumer<ObjectNode> change) throws IOException {
        Map<String, byte[]> entries = new LinkedHashMap<>(exported);
        ObjectNode campaign = (ObjectNode) json.readTree(entries.get("campaign.json"));
        change.accept(campaign);
        entries.put("campaign.json", json.writeValueAsBytes(campaign));
        return zip(entries);
    }

    private static ObjectNode map(ObjectNode campaign) {
        return (ObjectNode) campaign.get("maps").get(0);
    }

    private static ObjectNode first(ObjectNode campaign, String list) {
        return (ObjectNode) map(campaign).get(list).get(0);
    }

    private void refused(byte[] archive, String why) {
        long before = sessionRepository.count();
        assertThatThrownBy(() -> archives.importArchive(new ByteArrayInputStream(archive), "Morgan", null))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST))
                .hasMessageContaining(why);
        assertThat(sessionRepository.count()).isEqualTo(before);
    }

    static Stream<Arguments> refusedCampaigns() {
        return Stream.of(
                arguments("a newer format", (Consumer<ObjectNode>) c -> c.put("formatVersion", 2),
                        "This archive was made by a newer version of RemoteRPG"),
                arguments("no format", (Consumer<ObjectNode>) c -> c.put("formatVersion", 0),
                        "This archive was made by a newer version of RemoteRPG"),
                arguments("a medium wall thickness over 80", (Consumer<ObjectNode>) c -> c.put("mediumWallThickness", 81),
                        "A wall thickness must be between 6 and 80 pixels"),
                arguments("a thick wall thickness under 6", (Consumer<ObjectNode>) c -> c.put("thickWallThickness", 2),
                        "A wall thickness must be between 6 and 80 pixels"),
                arguments("no maps", (Consumer<ObjectNode>) c -> c.putArray("maps"),
                        "A campaign needs at least one map"),
                arguments("21 maps", (Consumer<ObjectNode>) c -> {
                    ObjectNode only = map(c);
                    ArrayNode maps = c.putArray("maps");
                    for (int i = 0; i < 21; i++) {
                        maps.add(only.deepCopy().put("sortOrder", i));
                    }
                }, "A campaign can have at most 20 maps"),
                arguments("a tiny map", (Consumer<ObjectNode>) c -> map(c).put("worldWidth", 99),
                        "Map size must be between 100 and"),
                arguments("a huge picture scale", (Consumer<ObjectNode>) c -> map(c).put("imageScale", 1000.0),
                        "The picture scale must be between"),
                arguments("a picture moved far away", (Consumer<ObjectNode>) c -> map(c).put("imageOffsetX", 10_000_000),
                        "The picture can be moved at most"),
                arguments("a grid opacity over 100%", (Consumer<ObjectNode>) c -> map(c).put("gridOpacity", 5.0),
                        "The grid opacity must be between"),
                arguments("a grid color by name", (Consumer<ObjectNode>) c -> map(c).put("gridColor", "red"),
                        "Grid color must be a hex value like #aabbcc"),
                arguments("a background color by name", (Consumer<ObjectNode>) c -> map(c).put("backgroundColor", "blue"),
                        "Background color must be a hex value like #aabbcc"),
                arguments("a token without a type", (Consumer<ObjectNode>) c -> first(c, "tokens").putNull("type"),
                        "Token type is required"),
                arguments("a token seeing 31 squares", (Consumer<ObjectNode>) c -> first(c, "tokens").put("visionRadius", 31),
                        "Vision must be between 0 and 30 squares"),
                arguments("a token turned by no number", (Consumer<ObjectNode>) c -> first(c, "tokens").put("rotation", "NaN"),
                        "Rotation out of range"),
                arguments("a token in an unknown state", (Consumer<ObjectNode>) c -> first(c, "tokens").putArray("states")
                        .addObject().put("name", "Petrified"), "Token Goblin is in a state the campaign does not have"),
                arguments("a token on an image the archive lacks",
                        (Consumer<ObjectNode>) c -> first(c, "tokens").put("imageId", UUID.randomUUID().toString()),
                        "Unknown image"),
                arguments("an empty token", (Consumer<ObjectNode>) c -> ((ArrayNode) map(c).get("tokens")).addNull(),
                        "The archive has an empty entry among the tokens"),
                arguments("a wall without a kind", (Consumer<ObjectNode>) c -> first(c, "walls").putNull("kind"),
                        "Wall kind is required"),
                arguments("a wall of no length", (Consumer<ObjectNode>) c -> first(c, "walls").put("x2", 0.0),
                        "Wall is too short"),
                arguments("a hairline drawing", (Consumer<ObjectNode>) c -> first(c, "strokes").put("width", 0.1),
                        "Stroke width must be from 0.5 to 1000"),
                arguments("a drawing wider than the pen's widest", (Consumer<ObjectNode>) c -> first(c, "strokes")
                        .put("width", 1000.5), "Stroke width must be from 0.5 to 1000"),
                arguments("a drawing with a lone value", (Consumer<ObjectNode>) c -> first(c, "strokes").putArray("points")
                        .add(1.0).add(2.0).add(3.0), "Invalid stroke points"),
                arguments("fog that is not Base64", (Consumer<ObjectNode>) c -> map(c).putObject("fog")
                        .put("visible", "!!!"), "Invalid fog of war"),
                arguments("two images with one id", (Consumer<ObjectNode>) c -> {
                    ArrayNode list = (ArrayNode) c.get("images");
                    list.add(list.get(0).deepCopy());
                }, "Every image needs its own id"),
                arguments("an image without a type", (Consumer<ObjectNode>) c -> ((ObjectNode) c.get("images").get(0))
                        .putNull("type"), "Image type is required"));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("refusedCampaigns")
    void isRefused(String what, Consumer<ObjectNode> change, String why) throws IOException {
        refused(changed(change), why);
    }

    /** Archives from before hold the PCs' exact fields of vision: whatever they say, it is left out. */
    @Test
    void theFieldsOfVisionOfAnOldArchiveAreLeftOut() throws IOException {
        byte[] old = changed(c -> map(c).putObject("fog").put("visible", "").put("explored", "Dw==")
                .put("seenWalls", "").put("sight", "AAAA").put("litSight", "!!!"));

        SessionInfo copy = archives.importArchive(new ByteArrayInputStream(old), "Morgan", null);

        JsonNode fog = json.readTree(unzip(export(copy.sessionId())).get("campaign.json")).get("maps").get(0).get("fog");
        assertThat(fog.get("explored").asString()).isEqualTo("Dw==");
        assertThat(fog.has("sight")).isFalse();
        assertThat(fog.has("litSight")).isFalse();
        assertThat(fog.path("dim").isString()).as("not said by the old archive, so not here either").isFalse();
    }

    @Test
    void onlyWhatIsInViewIsSeenWithoutLight() throws IOException {
        byte[] more = changed(c -> map(c).putObject("fog").put("visible", "Aw==").put("explored", "Dw==")
                .put("seenWalls", "").put("dim", "Bg=="));

        SessionInfo copy = archives.importArchive(new ByteArrayInputStream(more), "Morgan", null);

        JsonNode fog = json.readTree(unzip(export(copy.sessionId())).get("campaign.json")).get("maps").get(0).get("fog");
        assertThat(fog.get("dim").asString()).isEqualTo("Ag==");
    }

    @Test
    void whatIsSeenWithoutLightMustBeCells() throws IOException {
        refused(changed(c -> map(c).putObject("fog").put("visible", "").put("explored", "").put("seenWalls", "")
                .put("dim", "!!!")), "Invalid fog of war");
    }

    @Test
    void anImageThatIsNoPictureIsRefused() throws IOException {
        Map<String, byte[]> entries = new LinkedHashMap<>(exported);
        String file = json.readTree(entries.get("campaign.json")).get("images").get(0).get("file").asString();
        entries.put(file, "not a picture".getBytes(StandardCharsets.UTF_8));

        refused(zip(entries), "Only PNG, JPEG, GIF and WebP images are supported: " + file);
    }

    @Test
    void anArchiveWithoutTheCampaignFileIsRefused() throws IOException {
        Map<String, byte[]> entries = new LinkedHashMap<>(exported);
        entries.remove("campaign.json");

        refused(zip(entries), "The file is not a campaign archive: campaign.json is missing");
    }

    @Test
    void aCampaignFileThatIsEmptyOrNotJsonIsRefused() throws IOException {
        Map<String, byte[]> entries = new LinkedHashMap<>(exported);
        entries.put("campaign.json", "null".getBytes(StandardCharsets.UTF_8));
        refused(zip(entries), "campaign.json is empty");

        entries.put("campaign.json", "{\"name\": ".getBytes(StandardCharsets.UTF_8));
        refused(zip(entries), "campaign.json is not valid");
    }

    @Test
    void imagesKeepTheirKindInTheArchive_asJpegGifAndWebP() throws IOException {
        images.store(gm, sessionId, picture("photo.jpg", "jpg", "image/jpeg"), ImageType.TOKEN);
        images.store(gm, sessionId, picture("spin.gif", "gif", "image/gif"), ImageType.OBJECT);
        // A real picture of one pixel
        byte[] webp = Base64.getDecoder().decode("UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==");
        images.store(gm, sessionId, new MockMultipartFile("file", "leaf.webp", "image/webp", webp), ImageType.OBJECT);

        Map<String, byte[]> entries = unzip(export(sessionId));
        JsonNode list = json.readTree(entries.get("campaign.json")).get("images");

        assertThat(list.valueStream().map(i -> i.get("contentType").asString()))
                .containsExactlyInAnyOrder("image/jpeg", "image/gif", "image/webp");
        assertThat(list.valueStream().map(i -> i.get("file").asString()))
                .allSatisfy(file -> assertThat(entries).containsKey(file))
                .anySatisfy(file -> assertThat(file).endsWith(".jpg"))
                .anySatisfy(file -> assertThat(file).endsWith(".gif"))
                .anySatisfy(file -> assertThat(file).endsWith(".webp"));
    }

    private static MockMultipartFile picture(String name, String format, String contentType) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(4, 4, BufferedImage.TYPE_INT_RGB), format, out);
        return new MockMultipartFile("file", name, contentType, out.toByteArray());
    }

    private static Map<String, byte[]> unzip(byte[] archive) throws IOException {
        Map<String, byte[]> entries = new LinkedHashMap<>();
        try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(archive))) {
            ZipEntry entry;
            while ((entry = zip.getNextEntry()) != null) {
                entries.put(entry.getName(), zip.readAllBytes());
            }
        }
        return entries;
    }

    private static byte[] zip(Map<String, byte[]> entries) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(out)) {
            for (Map.Entry<String, byte[]> entry : entries.entrySet()) {
                zip.putNextEntry(new ZipEntry(entry.getKey()));
                zip.write(entry.getValue());
                zip.closeEntry();
            }
        }
        return out.toByteArray();
    }
}
