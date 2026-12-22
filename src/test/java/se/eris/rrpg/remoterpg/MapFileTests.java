package se.eris.rrpg.remoterpg;

import se.eris.rrpg.remoterpg.service.BackgroundDesignService;
import se.eris.rrpg.remoterpg.dto.BackgroundDesignDto;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockMultipartFile;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddNoteCommand;
import se.eris.rrpg.remoterpg.dto.AddObjectCommand;
import se.eris.rrpg.remoterpg.dto.BackgroundColorCommand;
import se.eris.rrpg.remoterpg.dto.HatchingCommand;
import se.eris.rrpg.remoterpg.dto.HatchingColorCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CampaignStateDto;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.LightSettings;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.RenameMapCommand;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SetTokenStateCommand;
import se.eris.rrpg.remoterpg.dto.SetTokenLightCommand;
import se.eris.rrpg.remoterpg.dto.SetTurnCommand;
import se.eris.rrpg.remoterpg.dto.StatesCommand;
import se.eris.rrpg.remoterpg.dto.SetVisionCommand;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.TurnsCommand;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignStatesRequest;
import se.eris.rrpg.remoterpg.dto.UpdateNoteCommand;
import se.eris.rrpg.remoterpg.dto.UpdateObjectCommand;
import se.eris.rrpg.remoterpg.repository.WallRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CampaignStates;
import se.eris.rrpg.remoterpg.service.DrawingCommands;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.MapFileService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.NoteCommands;
import se.eris.rrpg.remoterpg.service.ObjectCommands;
import se.eris.rrpg.remoterpg.service.ObjectImportService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.TurnTracker;
import se.eris.rrpg.remoterpg.service.WallCommands;
import se.eris.rrpg.remoterpg.web.MapFileController;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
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
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/** Exporting a map as a file and importing such a file as a new map. */
@ApplicationTest
class MapFileTests {

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    MapFileService mapFiles;
    @Autowired
    BackgroundDesignService backgroundDesigns;
    @Autowired
    MapService maps;
    @Autowired
    ImageService images;
    @Autowired
    TokenCommands tokens;
    @Autowired
    WallCommands wallCommands;
    @Autowired
    WallRepository walls;
    @Autowired
    NoteCommands notes;
    @Autowired
    ObjectCommands objects;
    @Autowired
    ObjectImportService objectImports;
    @Autowired
    DrawingCommands drawings;
    @Autowired
    TurnTracker turns;
    @Autowired
    CampaignStates states;
    @Autowired
    ArchiveService archives;
    @Autowired
    MapFileController controller;
    @Autowired
    PlayerFilter playerFilter;

    private final ObjectMapper json = new ObjectMapper();

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;

    @BeforeEach
    void setUp() {
        TestCampaign made = TestCampaign.create(sessions, members, snapshots, "Dungeon", "Alice");
        sessionId = made.sessionId();
        gm = made.gm();
        mapId = made.mapId();
        player = made.player();
    }

    private UUID background;
    private UUID goblinPicture;
    private UUID state;

    /** A map with some of everything on it, revealed to the players. */
    private void fill() {
        background = TestImages.storeBackground(images, gm, sessionId);
        maps.setImage(gm, sessionId, mapId, background, 1400, 1050);
        maps.setBackgroundColor(gm, sessionId, mapId, new BackgroundColorCommand("#123abc"));
        maps.setHatching(gm, sessionId, mapId, new HatchingCommand(true));
        maps.setHatchingColor(gm, sessionId, mapId, new HatchingColorCommand("#3a2f25"));
        images.store(gm, sessionId, TestImages.png("Unused.png"), ImageType.TOKEN);
        goblinPicture = images.store(gm, sessionId, TestImages.png("Goblin.png"), ImageType.TOKEN);
        UUID hero = tokens.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.PC, "Hero", "Brave", 105, 105,
                "#ff0000", player.participantId(), null)).token().id();
        tokens.setVision(gm, sessionId, mapId, Dtos.setVision(hero, 6));
        UUID goblin = tokens.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.NPC, "Goblin", "Sneaky", 600,
                300, "#00ff00", null, goblinPicture)).token().id();
        tokens.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(goblin, true));
        turns.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(true));
        turns.setTurn(gm, sessionId, mapId, new SetTurnCommand(4));
        turns.setStatesEnabled(gm, sessionId, mapId, new StatesCommand(true, true));
        state = states.list(sessionId).getFirst().id();
        turns.setTokenState(gm, sessionId, mapId, new SetTokenStateCommand(goblin, state, true, null));
        wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(210, 0, 210, 280, WallKind.DOOR, "#aa0000"));
        wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(0, 280, 210, 280, WallKind.SECRET_DOOR));
        objectImports.importObjects(gm, sessionId, mapId, "House.zip", new ByteArrayInputStream(ObjectsArchives.of(
                "[{\"name\":\"House\",\"width\":4,\"height\":3,\"walls\":"
                        + "[{\"x1\":-2,\"y1\":-1.5,\"x2\":2,\"y2\":-1.5,\"kind\":\"WALL\"}]}]")), 350, 350, false);
        drawings.addStroke(gm, sessionId, mapId, Dtos.addStroke("#123456", 3, List.of(10.0, 10.0, 50.5, 60.25)));
        UUID noteId = UUID.randomUUID();
        notes.addNote(gm, sessionId, mapId, new AddNoteCommand(noteId, "Clue", 70, 70));
        notes.updateNote(gm, sessionId, mapId, new UpdateNoteCommand(noteId, "Clue", "For all", "For the GM", true));
        UUID table = images.store(gm, sessionId, TestImages.png("Table.png"), ImageType.OBJECT);
        UUID canopy = images.store(gm, sessionId, TestImages.png("Canopy.png"), ImageType.OBJECT);
        UUID object = objects.addObject(gm, sessionId, mapId,
                new AddObjectCommand("Table", table, 140, 175, 2, 1.33, false, null, null)).object().id();
        objects.updateObject(gm, sessionId, mapId, new UpdateObjectCommand(object, "Table", table, 2, 1.33, true, true,
                true, false, null, null, null, null, canopy, true, new Light(4, "#ffcc88", 0.5, true, true)));
        tokens.setLight(gm, sessionId, mapId, new SetTokenLightCommand(hero, new Light(6, "#ffffff", 1, true, false)));
        tokens.setVision(gm, sessionId, mapId, new SetVisionCommand(hero, 6, 2));
        maps.setLight(gm, sessionId, mapId, new LightSettings(true, "#010203", false, 40));
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, false));
        wallCommands.recalculateFog(gm, sessionId, mapId);
        maps.setRevealed(gm, sessionId, mapId, new RevealMapCommand(true));
    }

    private MapBoardDto map(UUID id) {
        return board(snapshots, gm, sessionId).maps().stream().filter(m -> m.id().equals(id)).findFirst().orElseThrow();
    }

    private byte[] export(boolean npcs, boolean pcs) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        mapFiles.export(gm, sessionId, mapId, npcs, pcs, out);
        return out.toByteArray();
    }

    private MapBoardDto importMap(byte[] file) {
        return map(mapFiles.importMap(gm, sessionId, new ByteArrayInputStream(file)).mapId());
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
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(bytes)) {
            for (Map.Entry<String, byte[]> entry : entries.entrySet()) {
                zip.putNextEntry(new ZipEntry(entry.getKey()));
                zip.write(entry.getValue());
                zip.closeEntry();
            }
        }
        return bytes.toByteArray();
    }

    /** The file with its map.json's text changed. */
    private byte[] changed(byte[] file, UnaryOperator<String> change) throws IOException {
        Map<String, byte[]> entries = unzip(file);
        String text = new String(entries.get("map.json"), StandardCharsets.UTF_8);
        String now = change.apply(text);
        assertThat(now).isNotEqualTo(text);
        entries.put("map.json", now.getBytes(StandardCharsets.UTF_8));
        return zip(entries);
    }

    @Test
    void aMapComesBackAsANewHiddenMapWithEverythingOnIt() throws IOException {
        fill();

        MapBoardDto copy = importMap(export(true, true));

        MapBoardDto original = map(mapId);
        assertThat(copy.id()).isNotEqualTo(mapId);
        assertThat(copy.revealed()).isFalse();
        assertThat(copy.sortOrder()).isGreaterThan(original.sortOrder());
        assertThat(copy.turn()).isEqualTo(1);
        assertThat(original.fog().explored()).isNotEmpty();
        assertThat(copy.fog().explored()).isEmpty();
        assertThat(copy).usingRecursiveComparison()
                .ignoringFieldsMatchingRegexes("id", ".*\\.id", ".*authorParticipantId", "revealed", "sortOrder", "turn", "fog", "glows")
                .ignoringFields("tokens")
                .isEqualTo(original);
        assertThat(copy.tokens()).usingRecursiveComparison()
                .ignoringFields("id", "characterId", "ownerParticipantId", "revealed").isEqualTo(original.tokens());
        assertThat(copy.glows()).hasSameSizeAs(original.glows()).hasSize(1);
        assertThat(copy.walls()).hasSize(3);
        assertThat(walls.findByMapIdOrderByCreatedAt(copy.id())).filteredOn(w -> w.getObjectId() != null).singleElement()
                .satisfies(w -> assertThat(copy.objects()).extracting("id").contains(w.getObjectId()));
    }

    @Test
    void itsTokensAreNewCharactersWithoutOwners_andTheNpcsAreHidden() throws IOException {
        fill();

        MapBoardDto copy = importMap(export(true, true));

        List<UUID> characters = map(mapId).tokens().stream().map(TokenDto::characterId).toList();
        assertThat(copy.tokens()).hasSize(2).allSatisfy(token -> {
            assertThat(token.characterId()).isNotNull().isNotIn(characters);
            assertThat(token.ownerParticipantId()).isNull();
        });
        assertThat(copy.tokens()).filteredOn(t -> t.type() == TokenType.NPC).singleElement()
                .satisfies(npc -> {
                    assertThat(npc.revealed()).isFalse();
                    assertThat(npc.description()).isEqualTo("Sneaky");
                    assertThat(npc.states()).hasSize(1);
                });
    }

    @ParameterizedTest
    @CsvSource({"false,false,0", "true,false,1", "false,true,1", "true,true,2"})
    void tokensAreInTheFileOnlyAsAskedFor_andSoAreTheirPictures(boolean npcs, boolean pcs, int count) throws IOException {
        fill();

        Map<String, byte[]> file = unzip(export(npcs, pcs));

        JsonNode read = json.readTree(file.get("map.json"));
        assertThat(read.get("format").asString()).isEqualTo("rrpg-map");
        assertThat(read.get("map").get("tokens").size()).isEqualTo(count);
        assertThat(file.containsKey("images/" + goblinPicture + ".png")).isEqualTo(npcs);
        assertThat(file).containsKey("images/" + background + ".png").hasSize(1 + 3 + (npcs ? 1 : 0));
        assertThat(read.get("map").get("fog").isNull()).isTrue();
        assertThat(read.toString()).doesNotContain("Alice").contains("For the GM");
    }

    @Test
    void itsBackgroundDesignComesWithIt_inThisCampaignAndAnother() throws IOException {
        fill();
        JsonNode design = new ObjectMapper().readTree("{\"version\": 1, \"features\": []}");
        backgroundDesigns.save(gm, sessionId, mapId, new BackgroundDesignDto(background, design));
        byte[] file = export(true, true);

        MapBoardDto here = importMap(file);
        assertThat(backgroundDesigns.design(gm, sessionId, here.id())).hasValue(
                new BackgroundDesignDto(background, design));

        SessionInfo other = sessions.create(new CreateSessionRequest("Other", "GM"), null);
        ParticipantPrincipal otherGm = new ParticipantPrincipal(other.participantId(), other.sessionId(), Role.GM);
        UUID copy = mapFiles.importMap(otherGm, other.sessionId(), new ByteArrayInputStream(file)).mapId();
        BackgroundDesignDto there = backgroundDesigns.design(otherGm, other.sessionId(), copy).orElseThrow();
        assertThat(there.design()).isEqualTo(design);
        assertThat(there.imageId()).isNotNull().isNotEqualTo(background);
    }

    @Test
    void theCampaignsOwnPicturesAreUsedAgain_andAnotherCampaignGetsCopies() throws IOException {
        fill();
        byte[] file = export(true, true);
        int before = images.list(sessionId).size();

        assertThat(importMap(file).mapImageId()).isEqualTo(background);
        assertThat(images.list(sessionId)).hasSize(before);

        SessionInfo other = sessions.create(new CreateSessionRequest("Other", "GM"), null);
        ParticipantPrincipal otherGm = new ParticipantPrincipal(other.participantId(), other.sessionId(), Role.GM);
        UUID copy = mapFiles.importMap(otherGm, other.sessionId(), new ByteArrayInputStream(file)).mapId();
        MapBoardDto map = board(snapshots, otherGm, other.sessionId()).maps().stream()
                .filter(m -> m.id().equals(copy)).findFirst().orElseThrow();
        assertThat(map.mapImageId()).isNotEqualTo(background);
        assertThat(images.list(other.sessionId())).hasSize(4);
        assertThat(images.bytes(otherGm, other.sessionId(), map.mapImageId()))
                .isEqualTo(images.bytes(gm, sessionId, background));
    }

    @Test
    void aTokenLosesTheStatesTheCampaignDoesNotHave() throws IOException {
        fill();
        byte[] file = export(true, false);
        List<CampaignStateDto> others = states.list(sessionId).stream().filter(s -> !s.id().equals(state)).toList();
        states.update(gm, sessionId, new UpdateCampaignStatesRequest(others));

        assertThat(importMap(file).tokens()).singleElement()
                .satisfies(npc -> assertThat(npc.states()).isEmpty());
    }

    @Test
    void whatAChangedFileSaysOfRevealingIsIgnored() throws IOException {
        fill();

        MapBoardDto copy = importMap(changed(export(true, true), text -> text.replace("\"revealed\" : false", "\"revealed\" : true")));

        assertThat(copy.revealed()).isFalse();
        assertThat(copy.tokens()).filteredOn(t -> t.type() == TokenType.NPC)
                .allSatisfy(npc -> assertThat(npc.revealed()).isFalse());
    }

    @Nested
    class Refused {

        private void refused(byte[] file, String why) {
            int maps = board(snapshots, gm, sessionId).maps().size();
            int pictures = images.list(sessionId).size();
            Refusals.refused(() -> importMap(file), HttpStatus.BAD_REQUEST, why);
            assertThat(board(snapshots, gm, sessionId).maps()).hasSize(maps);
            assertThat(images.list(sessionId)).hasSize(pictures);
        }

        @Test
        void isWhatIsNoMapFile() throws IOException {
            ByteArrayOutputStream campaign = new ByteArrayOutputStream();
            archives.export(sessionId, campaign);

            refused("hello".getBytes(StandardCharsets.UTF_8), "not a valid map file");
            refused(campaign.toByteArray(), "map.json is missing");
            refused(changed(export(false, false), text -> text.replace("rrpg-map", "rrpg-objects")), "not a map file");
            refused(changed(export(false, false), text -> "nonsense"), "map.json is not valid");
            refused(changed(export(false, false), text -> "null"), "not a map file");
        }

        @Test
        void isANewerOne() throws IOException {
            refused(changed(export(false, false), text -> text.replace("\"version\" : 1", "\"version\" : 2")), "newer version");
        }

        @Test
        void isOneWithSomethingWrongOnTheMap_orAPictureMissing_andNothingIsStored() throws IOException {
            fill();
            byte[] file = export(true, true);

            refused(changed(file, text -> text.replace("#aa0000", "red")), "Wall color");
            Map<String, byte[]> entries = unzip(changed(file, text -> text.replace(background.toString(), UUID.randomUUID().toString())));
            refused(zip(entries), "lacks the image file");
        }

        @Test
        void isOneMoreMapThanACampaignHolds() throws IOException {
            byte[] file = export(false, false);
            for (int i = board(snapshots, gm, sessionId).maps().size(); i < 20; i++) {
                maps.addMap(gm, sessionId, new AddMapCommand(null));
            }

            refused(file, "at most 20 maps");
        }

        @Test
        void areAllButTheGm() throws IOException {
            byte[] file = export(false, false);

            Refusals.refused(() -> mapFiles.importMap(player, sessionId, new ByteArrayInputStream(file)),
                    HttpStatus.FORBIDDEN, "Only the game master");
            Refusals.refused(() -> mapFiles.export(player, sessionId, mapId, true, true, new ByteArrayOutputStream()),
                    HttpStatus.FORBIDDEN, "Only the game master");
            assertThatThrownBy(() -> mapFiles.exportName(gm, sessionId, UUID.randomUUID()))
                    .hasMessageContaining("Map not found");
        }
    }

    @Test
    void theGmDownloadsAndUploadsIt_andThePlayersHearNothing() throws IOException {
        maps.renameMap(gm, sessionId, mapId, new RenameMapCommand("Cellar: 1/2"));
        MockHttpServletResponse response = new MockHttpServletResponse();

        controller.exportMap(sessionId, mapId, false, false, gm, new MockHttpServletRequest(), response);

        assertThat(response.getContentType()).isEqualTo("application/zip");
        assertThat(response.getHeader("Content-Disposition")).contains("Cellar_ 1_2.rrpgmap.zip");
        UUID imported = controller.importMap(sessionId, new MockMultipartFile("file", response.getContentAsByteArray()),
                gm).get("mapId");
        assertThat(map(imported).name()).isEqualTo("Cellar: 1/2");

        BoardEvent event = mapFiles.importMap(gm, sessionId, new ByteArrayInputStream(response.getContentAsByteArray()));
        assertThat(event.type()).isEqualTo(EventType.MAP_IMPORTED);
        assertThat(playerFilter.forPlayers(event)).isNull();
        assertThat(board(snapshots, player, sessionId).maps()).extracting(MapBoardDto::id).doesNotContain(imported);
    }

    @Test
    void fileNamesKeepLettersAndReplaceTheRest() {
        assertThat(MapFileService.fileName("Örebro")).isEqualTo("Örebro.rrpgmap.zip");
        assertThat(MapFileService.fileName(" ")).isEqualTo("map.rrpgmap.zip");
    }
}
