package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddNoteCommand;
import se.eris.rrpg.remoterpg.dto.AddStrokeCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.NoteDto;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SessionSettings;
import se.eris.rrpg.remoterpg.dto.SetVisionCommand;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.UpdateNoteCommand;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.fog.SeenWalls;
import se.eris.rrpg.remoterpg.repository.FogStateRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.BoardService;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.UnaryOperator;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@Import(TestcontainersConfiguration.class)
@SpringBootTest
class ArchiveTests {

    @Autowired
    SessionService sessions;
    @Autowired
    BoardService board;
    @Autowired
    MapService maps;
    @Autowired
    ImageService images;
    @Autowired
    ArchiveService archives;
    @Autowired
    GameSessionRepository sessionRepository;
    @Autowired
    ParticipantRepository participantRepository;
    @Autowired
    FogStateRepository fogStates;

    private final ObjectMapper json = new ObjectMapper();

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;
    String joinCode;

    @BeforeEach
    void setUp() {
        SessionInfo info = sessions.create(new CreateSessionRequest("Lost Mine", "Morgan"));
        gm = new ParticipantPrincipal(info.participantId(), info.sessionId(), Role.GM);
        sessionId = info.sessionId();
        joinCode = info.joinCode();
        mapId = sessions.snapshot(gm, sessionId).maps().getFirst().id();
        SessionInfo joined = sessions.join(new JoinSessionRequest(joinCode, "Alice", null)).info();
        player = new ParticipantPrincipal(joined.participantId(), sessionId, Role.PLAYER);
    }

    @Test
    void anExportedCampaignComesBackAsANewCampaignWithEverythingOnIt() throws IOException {
        board.updateSettings(gm, sessionId, new SessionSettings(false, false, true, 24));
        UUID background = TestImages.storeBackground(images, gm, sessionId);
        maps.setImage(gm, sessionId, mapId, background, 1400, 1050);
        UUID picture = images.store(gm, sessionId, TestImages.png("Goblin.png"), ImageType.TOKEN);
        UUID pc = board.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.PC, "Hero", "Brave", 105, 105,
                "#ff0000", player.participantId(), null)).token().id();
        board.setVision(gm, sessionId, mapId, new SetVisionCommand(pc, 6));
        board.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.NPC, "Goblin", "Sneaky", 600, 300,
                "#00ff00", null, picture));
        board.addWall(gm, sessionId, mapId, new AddWallCommand(210, 0, 210, 280, WallKind.DOOR, "#aa0000"));
        board.addWall(gm, sessionId, mapId, new AddWallCommand(0, 280, 210, 280, WallKind.SECRET_DOOR));
        board.addStroke(gm, sessionId, mapId, new AddStrokeCommand("#123456", 3, List.of(10.0, 10.0, 50.5, 60.25)));
        UUID noteId = UUID.randomUUID();
        board.addNote(gm, sessionId, mapId, new AddNoteCommand(noteId, "Clue", 70, 70));
        board.updateNote(gm, sessionId, mapId, new UpdateNoteCommand(noteId, "Clue", "For all", "For the GM", true));
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, false));
        board.recalculateFog(gm, sessionId, mapId);
        UUID secondMap = maps.addMap(gm, sessionId, new AddMapCommand("Cellar")).map().id();
        board.addToken(gm, sessionId, secondMap, new AddTokenCommand(TokenType.NPC, "Rat", null, 35, 35, "#777777",
                null, null));

        SessionInfo imported = archives.importArchive(gm, new ByteArrayInputStream(export(sessionId)));

        assertThat(imported.sessionId()).isNotEqualTo(sessionId);
        assertThat(imported.sessionName()).isEqualTo("Lost Mine");
        assertThat(imported.joinCode()).isNotEqualTo(joinCode);
        assertThat(imported.role()).isEqualTo(Role.GM);
        assertThat(imported.displayName()).isEqualTo("Morgan");
        assertThat(participantRepository.findBySessionIdOrderByCreatedAt(imported.sessionId()))
                .singleElement()
                .satisfies(p -> assertThat(p.getId()).isEqualTo(imported.participantId()));

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        var original = sessions.snapshot(gm, sessionId);
        var copy = sessions.snapshot(newGm, imported.sessionId());
        assertThat(copy.settings()).isEqualTo(original.settings());
        assertThat(copy.maps()).hasSize(2);
        Map<UUID, String> originalImages = imageNames(gm, sessionId);
        Map<UUID, String> copiedImages = imageNames(gm, imported.sessionId());
        assertThat(copiedImages.values()).containsExactlyElementsOf(originalImages.values());
        for (int i = 0; i < original.maps().size(); i++) {
            assertThat(withoutIds(copy.maps().get(i), copiedImages))
                    .isEqualTo(withoutIds(original.maps().get(i), originalImages));
        }

        // The players' token is GM controlled now, as there are no players yet.
        assertThat(copy.maps().getFirst().tokens()).first().extracting(TokenDto::ownerParticipantId).isNull();
        // The fog still knows which walls the PC has looked at, under their new ids.
        WallDto originalWall = original.maps().getFirst().walls().getFirst();
        WallDto copiedWall = copy.maps().getFirst().walls().getFirst();
        double length = Math.hypot(originalWall.x2() - originalWall.x1(), originalWall.y2() - originalWall.y1());
        double[] seen = SeenWalls.fromBytes(fogStates.findById(mapId).orElseThrow().getSeenWalls())
                .extent(originalWall.id(), length);
        assertThat(seen).isNotNull();
        assertThat(SeenWalls.fromBytes(fogStates.findById(copy.maps().getFirst().id()).orElseThrow().getSeenWalls())
                .extent(copiedWall.id(), length)).containsExactly(seen);
        // The images' bytes came along.
        UUID copiedBackground = copy.maps().getFirst().mapImageId();
        assertThat(images.getForAdmin(gm, imported.sessionId(), copiedBackground).getData())
                .isEqualTo(images.getForAdmin(gm, sessionId, background).getData());
    }

    @Test
    void theArchiveHoldsTheCampaignAsJsonAndEveryImageAsAFile() throws IOException {
        UUID background = TestImages.storeBackground(images, gm, sessionId);

        Map<String, byte[]> entries = unzip(export(sessionId));

        assertThat(entries).containsOnlyKeys("campaign.json", "images/" + background + ".png");
        JsonNode campaign = json.readTree(entries.get("campaign.json"));
        assertThat(campaign.get("formatVersion").asInt()).isEqualTo(1);
        assertThat(campaign.get("name").asString()).isEqualTo("Lost Mine");
        assertThat(campaign.toString()).doesNotContain(joinCode).doesNotContain("Alice");
    }

    @Test
    void invalidValuesAreRejectedAndNothingIsCreated() throws IOException {
        long before = sessionRepository.count();
        byte[] archive = rewrite(export(sessionId), campaign -> campaign.put("doorThickness", 999));

        assertThatThrownBy(() -> archives.importArchive(gm, new ByteArrayInputStream(archive)))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("400")
                .hasMessageContaining("door thickness");
        assertThat(sessionRepository.count()).isEqualTo(before);
    }

    @Test
    void anImageMissingFromTheArchiveIsRejected() throws IOException {
        TestImages.storeBackground(images, gm, sessionId);
        Map<String, byte[]> entries = unzip(export(sessionId));
        entries.keySet().removeIf(name -> name.startsWith("images/"));

        assertThatThrownBy(() -> archives.importArchive(gm, new ByteArrayInputStream(zip(entries))))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("lacks the image file");
    }

    @Test
    void aFileThatIsNotAnArchiveIsRejected() {
        assertThatThrownBy(() -> archives.importArchive(gm, new ByteArrayInputStream("hello".getBytes())))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("400");
    }

    @Test
    void playersCannotExportOrImport() throws IOException {
        byte[] archive = export(sessionId);

        assertThatThrownBy(() -> archives.export(player, sessionId, new ByteArrayOutputStream()))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> archives.importArchive(player, new ByteArrayInputStream(archive)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void fileNamesKeepLettersAndReplaceTheRest() {
        assertThat(ArchiveService.fileName("Tomb of Annihilation: Part 1/2")).isEqualTo("Tomb of Annihilation_ Part 1_2.rrpg.zip");
        assertThat(ArchiveService.fileName("Örebro")).isEqualTo("Örebro.rrpg.zip");
        assertThat(ArchiveService.fileName("???")).isEqualTo("_.rrpg.zip");
    }

    // ---- helpers ----

    private byte[] export(UUID session) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        archives.export(gm, session, out);
        return out.toByteArray();
    }

    private Map<UUID, String> imageNames(ParticipantPrincipal admin, UUID session) {
        Map<UUID, String> names = new LinkedHashMap<>();
        images.list(admin, session).reversed().forEach(image -> names.put(image.id(), image.name()));
        return names;
    }

    /** What is on a map, with ids left out and images named, so a map and its imported copy compare equal. */
    private record MapContent(MapBoardDto map, List<TokenDto> tokens, List<StrokeDto> strokes, List<WallDto> walls,
                              List<NoteDto> notes) {
    }

    private static MapContent withoutIds(MapBoardDto map, Map<UUID, String> imageNames) {
        UUID none = new UUID(0, 0);
        MapBoardDto settings = new MapBoardDto(none, map.name(), map.mapImageId() == null ? null : nameId(
                imageNames.get(map.mapImageId())), map.fogEnabled(), map.autoRecalculateFog(), map.revealed(),
                map.originX(), map.originY(), map.worldWidth(), map.worldHeight(), map.showGrid(), map.gridColor(),
                map.imageScale(), map.imageOffsetX(), map.imageOffsetY(), map.gridOpacity(), List.of(), List.of(),
                List.of(), List.of(), map.fog());
        return new MapContent(settings,
                map.tokens().stream().map(t -> new TokenDto(none, t.type(), t.label(), t.description(), t.x(), t.y(),
                        t.color(), null, t.imageId() == null ? null : nameId(imageNames.get(t.imageId())),
                        t.visionRadius())).toList(),
                map.strokes().stream().map(s -> new StrokeDto(none, s.color(), s.width(), s.points(),
                        s.playerDrawn())).toList(),
                map.walls().stream().map(w -> new WallDto(none, w.x1(), w.y1(), w.x2(), w.y2(), w.kind(),
                        w.doorOpen(), w.revealed(), w.color())).toList(),
                map.notes().stream().map(n -> new NoteDto(none, n.title(), n.playerText(), n.gmText(), n.x(), n.y(),
                        n.revealed())).toList());
    }

    private static UUID nameId(String name) {
        return UUID.nameUUIDFromBytes(name.getBytes());
    }

    private byte[] rewrite(byte[] archive, UnaryOperator<ObjectNode> change) throws IOException {
        Map<String, byte[]> entries = unzip(archive);
        ObjectNode campaign = (ObjectNode) json.readTree(entries.get("campaign.json"));
        entries.put("campaign.json", json.writeValueAsBytes(change.apply(campaign)));
        return zip(entries);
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
