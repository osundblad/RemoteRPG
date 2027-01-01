package se.eris.rrpg.remoterpg;

import tools.jackson.databind.node.ArrayNode;
import se.eris.rrpg.remoterpg.service.BackgroundDesignService;
import se.eris.rrpg.remoterpg.dto.BackgroundDesignDto;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.BoardTool;
import se.eris.rrpg.remoterpg.domain.ClockKind;
import se.eris.rrpg.remoterpg.domain.GridShape;
import se.eris.rrpg.remoterpg.domain.HitRoll;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.Distances;
import se.eris.rrpg.remoterpg.domain.SquareScale;
import se.eris.rrpg.remoterpg.domain.TokenSnap;
import se.eris.rrpg.remoterpg.domain.TestRules;
import se.eris.rrpg.remoterpg.domain.RollRange;
import se.eris.rrpg.remoterpg.domain.StatModifierStyle;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.domain.WallCap;
import se.eris.rrpg.remoterpg.domain.WallThickness;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddNoteCommand;
import se.eris.rrpg.remoterpg.dto.AddObjectCommand;
import se.eris.rrpg.remoterpg.dto.AddClockCommand;
import se.eris.rrpg.remoterpg.dto.AddHandoutCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.CreatureDto;
import se.eris.rrpg.remoterpg.dto.CreatureSource;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectRequest;
import se.eris.rrpg.remoterpg.dto.ClockDto;
import se.eris.rrpg.remoterpg.dto.FillClockRequest;
import se.eris.rrpg.remoterpg.dto.HandoutDto;
import se.eris.rrpg.remoterpg.dto.UpdateCreaturesRequest;
import se.eris.rrpg.remoterpg.dto.UpdateClockCommand;
import se.eris.rrpg.remoterpg.dto.UpdateHandoutCommand;
import se.eris.rrpg.remoterpg.dto.BackgroundColorCommand;
import se.eris.rrpg.remoterpg.dto.HatchingCommand;
import se.eris.rrpg.remoterpg.dto.HatchingColorCommand;
import se.eris.rrpg.remoterpg.dto.MapScaleCommand;
import se.eris.rrpg.remoterpg.dto.MapElevationLimitsCommand;
import se.eris.rrpg.remoterpg.dto.MapGridCommand;
import se.eris.rrpg.remoterpg.dto.MapTokenSnapCommand;
import se.eris.rrpg.remoterpg.dto.BoardSnapshot;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.AreaDto;
import se.eris.rrpg.remoterpg.dto.DefaultVisionCommand;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.PlacementAreasCommand;
import se.eris.rrpg.remoterpg.dto.SetActedCommand;
import se.eris.rrpg.remoterpg.dto.SetTurnCommand;
import se.eris.rrpg.remoterpg.dto.SettingsChange;
import se.eris.rrpg.remoterpg.dto.TurnsCommand;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.MoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.FloorDto;
import se.eris.rrpg.remoterpg.dto.NoteDto;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SetTokenElevationCommand;
import se.eris.rrpg.remoterpg.dto.SheetLayoutNode;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.TokenStateDto;
import se.eris.rrpg.remoterpg.dto.CampaignStateDto;
import se.eris.rrpg.remoterpg.dto.SetTokenStateCommand;
import se.eris.rrpg.remoterpg.dto.StatesCommand;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignStatesRequest;
import se.eris.rrpg.remoterpg.dto.UpdateNoteCommand;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.fog.SeenWalls;
import se.eris.rrpg.remoterpg.repository.FogStateRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CampaignPicture;
import se.eris.rrpg.remoterpg.service.SheetLayouts;
import se.eris.rrpg.remoterpg.service.BoardSettings;
import se.eris.rrpg.remoterpg.service.DrawingCommands;
import se.eris.rrpg.remoterpg.service.NoteCommands;
import se.eris.rrpg.remoterpg.service.ObjectCommands;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.TurnTracker;
import se.eris.rrpg.remoterpg.service.WallCommands;
import se.eris.rrpg.remoterpg.service.CampaignStates;
import se.eris.rrpg.remoterpg.service.CampaignTests;
import se.eris.rrpg.remoterpg.service.CampaignCreatures;
import se.eris.rrpg.remoterpg.service.GeneratorService;
import se.eris.rrpg.remoterpg.service.CampaignGears;
import se.eris.rrpg.remoterpg.service.CampaignSkills;
import se.eris.rrpg.remoterpg.dto.GearDto;
import se.eris.rrpg.remoterpg.dto.SheetGearRequest;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignGearRequest;
import se.eris.rrpg.remoterpg.domain.GearEffects;
import se.eris.rrpg.remoterpg.service.CampaignStats;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.dto.CampaignSkillDto;
import se.eris.rrpg.remoterpg.dto.CampaignStatDto;
import se.eris.rrpg.remoterpg.dto.CharacterSheetDto;
import se.eris.rrpg.remoterpg.dto.SetCurrentHpRequest;
import se.eris.rrpg.remoterpg.dto.SetStatModifierRequest;
import se.eris.rrpg.remoterpg.dto.SheetInput;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignSkillsRequest;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignStatsRequest;
import se.eris.rrpg.remoterpg.dto.WeaponDto;
import se.eris.rrpg.remoterpg.dto.WoundDto;
import se.eris.rrpg.remoterpg.service.HitLocations;
import se.eris.rrpg.remoterpg.dto.HitLocationDto;
import se.eris.rrpg.remoterpg.dto.HitLocationTableDto;
import se.eris.rrpg.remoterpg.dto.HitPointsDto;
import se.eris.rrpg.remoterpg.service.ClockCommands;
import se.eris.rrpg.remoterpg.service.HandoutCommands;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.UnaryOperator;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

@ApplicationTest
class ArchiveTests {

    @Autowired
    CampaignStats campaignStats;
    @Autowired
    CampaignSkills campaignSkills;
    @Autowired
    CampaignGears campaignGears;
    @Autowired
    CharacterSheets characterSheets;
    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    BoardSettings boardSettings;
    @Autowired
    TurnTracker turnTracker;
    @Autowired
    NoteCommands noteCommands;
    @Autowired
    ObjectCommands objectCommands;
    @Autowired
    WallCommands wallCommands;
    @Autowired
    DrawingCommands drawingCommands;
    @Autowired
    MapService maps;
    @Autowired
    ImageService images;
    @Autowired
    ArchiveService archives;
    @Autowired
    CampaignPicture campaignPicture;
    @Autowired
    BackgroundDesignService backgroundDesigns;
    @Autowired
    SheetLayouts sheetLayouts;
    @Autowired
    GameSessionRepository sessionRepository;
    @Autowired
    ParticipantRepository participantRepository;
    @Autowired
    FogStateRepository fogStates;
    @Autowired
    CampaignStates campaignStates;
    @Autowired
    HitLocations hitLocations;
    @Autowired
    CampaignTests campaignTests;
    @Autowired
    HandoutCommands handoutCommands;
    @Autowired
    ClockCommands clockCommands;
    @Autowired
    CampaignCreatures campaignCreatures;
    @Autowired
    GeneratorService generator;

    private final ObjectMapper json = new ObjectMapper();

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;
    String joinCode;

    @BeforeEach
    void setUp() {
        SessionInfo info = sessions.create(new CreateSessionRequest("Lost Mine", "Morgan"), null);
        gm = new ParticipantPrincipal(info.participantId(), info.sessionId(), Role.GM);
        sessionId = info.sessionId();
        joinCode = info.joinCode();
        mapId = board(snapshots, gm, sessionId).maps().getFirst().id();
        SessionInfo joined = members.join(new JoinSessionRequest(joinCode, "Alice", null), null).info();
        player = new ParticipantPrincipal(joined.participantId(), sessionId, Role.PLAYER);
    }

    @Test
    void export_theCampaignsPictureComesBackWithIt_byItsNewId() throws IOException {
        UUID picture = TestImages.storeBackground(images, gm, sessionId);
        campaignPicture.update(gm, sessionId, picture);

        SessionInfo imported = importArchive(new ByteArrayInputStream(export(sessionId)));

        UUID copied = sessionRepository.require(imported.sessionId()).getRules().campaignImageId();
        assertThat(copied).isNotNull().isNotEqualTo(picture);
        assertThat(imageNames(gm, imported.sessionId())).containsKey(copied);
        assertThat(imported.imageId()).isEqualTo(copied);
    }

    @Test
    void export_aMapsBackgroundDesignComesBackWithIt_itsPictureByItsNewId() throws IOException {
        UUID background = TestImages.storeBackground(images, gm, sessionId);
        maps.setImage(gm, sessionId, mapId, background, 1400, 1050);
        JsonNode design = json.readTree(
                "{\"version\": 1, \"base\": {\"material\": \"sand\"}, \"features\": [{\"kind\": \"lake\", \"later\": true}]}");
        backgroundDesigns.save(gm, sessionId, mapId, new BackgroundDesignDto(background, design));

        SessionInfo imported = importArchive(new ByteArrayInputStream(export(sessionId)));

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        MapBoardDto copy = board(snapshots, newGm, imported.sessionId()).maps().getFirst();
        BackgroundDesignDto kept = backgroundDesigns.design(newGm, imported.sessionId(), copy.id()).orElseThrow();
        assertThat(kept.design()).isEqualTo(design);
        assertThat(kept.imageId()).isEqualTo(copy.mapImageId()).isNotEqualTo(background);
    }

    @Test
    void import_aMapWithoutADesign_orWithOneThatIsNone_comesInWithoutOne() throws IOException {
        backgroundDesigns.save(gm, sessionId, mapId, new BackgroundDesignDto(null, json.readTree("{\"version\": 1}")));
        byte[] archive = export(sessionId);

        for (byte[] changed : List.of(
                rewrite(archive, campaign -> {
                    ((ObjectNode) campaign.get("maps").get(0)).remove("backgroundDesign");
                    return campaign;
                }),
                rewrite(archive, campaign -> {
                    ((ObjectNode) campaign.get("maps").get(0).get("backgroundDesign")).put("design", "a lake");
                    return campaign;
                }))) {
            SessionInfo imported = importArchive(new ByteArrayInputStream(changed));
            ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(),
                    Role.GM);
            UUID copy = board(snapshots, newGm, imported.sessionId()).maps().getFirst().id();
            assertThat(backgroundDesigns.design(newGm, imported.sessionId(), copy)).isEmpty();
        }
    }

    @Test
    void export_anExportedCampaignComesBackAsANewCampaignWithEverythingOnIt() throws IOException {
        boardSettings.updateSettings(gm, sessionId,
                new SettingsChange(false, false, true, 24, 24, 44, false));
        UUID background = TestImages.storeBackground(images, gm, sessionId);
        maps.setImage(gm, sessionId, mapId, background, 1400, 1050);
        maps.setBackgroundColor(gm, sessionId, mapId, new BackgroundColorCommand("#123abc"));
        maps.setHatching(gm, sessionId, mapId, new HatchingCommand(true));
        maps.setHatchingColor(gm, sessionId, mapId, new HatchingColorCommand("#3a2f25"));
        maps.setScale(gm, sessionId, mapId, new MapScaleCommand(new SquareScale(1.0, "km")));
        maps.setTokenSnap(gm, sessionId, mapId, new MapTokenSnapCommand(TokenSnap.HALF));
        maps.setDefaultVision(gm, sessionId, mapId, new DefaultVisionCommand(12));
        maps.setPlacementAreas(gm, sessionId, mapId, new PlacementAreasCommand(new AreaDto(70, 140, 560, 140), null,
                new AreaDto(700, 840, 490, 210)));
        UUID picture = images.store(gm, sessionId, TestImages.png("Goblin.png"), ImageType.TOKEN);
        UUID pc = tokenCommands.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.PC, "Hero", "Brave", 105, 105,
                "#ff0000", player.participantId(), null)).token().id();
        tokenCommands.setVision(gm, sessionId, mapId, Dtos.setVision(pc, 6));
        UUID goblin = tokenCommands.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.NPC, "Goblin", "Sneaky", 600,
                300, "#00ff00", null, picture)).token().id();
        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(goblin, 600, 300, 90.0, true));
        turnTracker.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(true));
        turnTracker.setTurn(gm, sessionId, mapId, new SetTurnCommand(4));
        turnTracker.setActed(gm, sessionId, mapId, new SetActedCommand(goblin, true));
        wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(210, 0, 210, 280, WallKind.DOOR, "#aa0000"));
        wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(0, 280, 210, 280, WallKind.SECRET_DOOR));
        wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(420, 0, 420, 140, WallKind.WINDOW, "#8b8680"));
        wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(560, 0, 560, 140, WallKind.WALL, null, null,
                null, WallThickness.THICK, WallCap.BUTT));
        drawingCommands.addStroke(gm, sessionId, mapId, Dtos.addStroke("#123456", 3, List.of(10.0, 10.0, 50.5, 60.25)));
        UUID noteId = UUID.randomUUID();
        noteCommands.addNote(gm, sessionId, mapId, new AddNoteCommand(noteId, "Clue", 70, 70));
        noteCommands.updateNote(gm, sessionId, mapId, new UpdateNoteCommand(noteId, "Clue", "For all", "For the GM", true));
        UUID table = images.store(gm, sessionId, TestImages.png("Table.png"), ImageType.OBJECT);
        UUID objectId = objectCommands.addObject(gm, sessionId, mapId, new AddObjectCommand("Table", table, 140, 175, 2, 1.33, false, null, "A **sturdy** table"))
                .object().id();
        objectCommands.moveObject(gm, sessionId, mapId, new MoveObjectCommand(objectId, 150, 180, 45, true));
        UUID canopy = images.store(gm, sessionId, TestImages.png("Canopy.png"), ImageType.OBJECT);
        objectCommands.updateObject(gm, sessionId, mapId, Dtos.updateObject(objectId, "Table", table, 2, 1.33, true, true, true, false, null, null, null, null, canopy, true));
        objectCommands.addObject(gm, sessionId, mapId, new AddObjectCommand("Well", table, 350, 175, 1.5, 1.5, true, null, null));
        UUID pillar = objectCommands.addObject(gm, sessionId, mapId, new AddObjectCommand("Pillar", null, 420, 175, 1, 1, true, "#aa3300", null))
                .object().id();
        objectCommands.updateObject(gm, sessionId, mapId, Dtos.updateObject(pillar, "Darkness", null, 1, 1, false, false, false, true, null, null, 1, 0.6, null, null));
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, false));
        wallCommands.recalculateFog(gm, sessionId, mapId);
        UUID secondMap = maps.addMap(gm, sessionId, new AddMapCommand("Cellar")).map().id();
        tokenCommands.addToken(gm, sessionId, secondMap, Dtos.addToken(TokenType.NPC, "Rat", null, 35, 35, "#777777",
                null, null));
        tokenCommands.copyTokens(gm, sessionId, secondMap, Dtos.copyTokens(List.of(pc), 105, 35));

        // When
        SessionInfo imported = importArchive(new ByteArrayInputStream(export(sessionId)));

        // Then
        assertThat(imported.sessionId()).isNotEqualTo(sessionId);
        assertThat(imported.sessionName()).isEqualTo("Lost Mine");
        assertThat(imported.joinCode()).isNotEqualTo(joinCode);
        assertThat(imported.role()).isEqualTo(Role.GM);
        assertThat(imported.displayName()).isEqualTo("Morgan");
        assertThat(participantRepository.findBySessionIdOrderByCreatedAt(imported.sessionId()))
                .singleElement()
                .satisfies(p -> assertThat(p.getId()).isEqualTo(imported.participantId()));

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        var original = board(snapshots, gm, sessionId);
        var copy = board(snapshots, newGm, imported.sessionId());
        assertThat(copy.settings()).usingRecursiveComparison().ignoringFields("tools")
                .isEqualTo(original.settings());
        // The campaign started with Draw alone; what it holds turns on the tools for it.
        assertThat(original.settings().tools()).containsExactly(BoardTool.DRAW);
        assertThat(copy.settings().tools()).containsExactly(BoardTool.DRAW, BoardTool.WALLS, BoardTool.NOTES,
                BoardTool.SHEET, BoardTool.OBJECTS);
        assertThat(copy.maps()).hasSize(2);
        Map<UUID, String> originalImages = imageNames(gm, sessionId);
        Map<UUID, String> copiedImages = imageNames(gm, imported.sessionId());
        assertThat(copiedImages.values()).containsExactlyElementsOf(originalImages.values());
        for (int i = 0; i < original.maps().size(); i++) {
            assertThat(withoutIds(copy.maps().get(i), copiedImages))
                    .isEqualTo(withoutIds(original.maps().get(i), originalImages));
        }
        assertThat(copy.maps().getFirst().objects()).filteredOn(o -> o.name().equals("Darkness")).singleElement()
                .satisfies(o -> {
                    assertThat(o.visionLimit()).isEqualTo(1);
                    assertThat(o.opacity()).isEqualTo(0.6);
                });

        // The hero and its copy on the cellar are still one character, under a new character id.
        UUID heroCharacter = copy.maps().getFirst().tokens().stream().filter(t -> t.label().equals("Hero"))
                .findFirst().orElseThrow().characterId();
        assertThat(copy.maps().get(1).tokens()).filteredOn(t -> t.label().equals("Hero")).singleElement()
                .extracting(TokenDto::characterId).isEqualTo(heroCharacter);
        assertThat(heroCharacter).isNotEqualTo(original.maps().getFirst().tokens().stream()
                .filter(t -> t.label().equals("Hero")).findFirst().orElseThrow().characterId());
        assertThat(copy.maps().get(1).tokens()).filteredOn(t -> t.label().equals("Rat")).singleElement()
                .extracting(TokenDto::characterId).isNotEqualTo(heroCharacter);
        assertThat(copy.maps().getFirst().tokens()).filteredOn(t -> t.label().equals("Goblin")).singleElement()
                .extracting(TokenDto::rotation).isEqualTo(90.0);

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
        assertThat(images.bytesForAdmin(imported.sessionId(), copiedBackground))
                .isEqualTo(images.bytesForAdmin(sessionId, background));
    }

    @Test
    void export_theArchiveHoldsTheCampaignAsJsonAndEveryImageAsAFile() throws IOException {
        UUID background = TestImages.storeBackground(images, gm, sessionId);

        // When
        Map<String, byte[]> entries = unzip(export(sessionId));

        // Then
        assertThat(entries).containsOnlyKeys("campaign.json", "images/" + background + ".png");
        JsonNode campaign = json.readTree(entries.get("campaign.json"));
        assertThat(campaign.get("formatVersion").asInt()).isEqualTo(1);
        assertThat(campaign.get("name").asString()).isEqualTo("Lost Mine");
        assertThat(campaign.toString()).doesNotContain(joinCode).doesNotContain("Alice");
    }

    @Test
    void importArchive_tokensFromArchivesMadeBeforeTheyCouldBeTurnedFaceUp() throws IOException {
        UUID goblin = tokenCommands.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.NPC, "Goblin", null, 100, 100,
                "#00ff00", null, null)).token().id();
        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(goblin, 100, 100, 45.0, true));
        byte[] archive = rewrite(export(sessionId), campaign -> {
            campaign.get("maps").forEach(map -> map.get("tokens")
                    .forEach(token -> ((ObjectNode) token).remove("rotation")));
            return campaign;
        });

        // When
        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));

        // Then
        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        assertThat(board(snapshots, newGm, imported.sessionId()).maps().getFirst().tokens())
                .singleElement().extracting(TokenDto::rotation).isEqualTo(0.0);
    }

    @Test
    void aWallThatBendsComesBackWithItsBends_andOneOfTooManyLinesIsRefused() throws IOException {
        wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(0, 0, 210, 70, WallKind.WALL, null, null, null,
                null, null, List.of(70.0, 0.0, 70.0, 70.0)));
        byte[] archive = export(sessionId);

        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        assertThat(board(snapshots, newGm, imported.sessionId()).maps().getFirst().walls())
                .filteredOn(w -> w.bends() != null).singleElement()
                .extracting(WallDto::bends).isEqualTo(List.of(70.0, 0.0, 70.0, 70.0));

        // A secret door in it knows which wall it is in there too, as the players are shown it in that wall's look
        wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(50, 0, 70, 20, WallKind.SECRET_DOOR, null, null,
                UUID.randomUUID(), null, null, null));
        SessionInfo withDoor = importArchive(new ByteArrayInputStream(export(sessionId)));
        ParticipantPrincipal doorGm = new ParticipantPrincipal(withDoor.participantId(), withDoor.sessionId(), Role.GM);
        List<WallDto> wallsThere = board(snapshots, doorGm, withDoor.sessionId()).maps().getFirst().walls();
        WallDto door = wallsThere.stream().filter(w -> w.kind() == WallKind.SECRET_DOOR).findFirst().orElseThrow();
        assertThat(wallsThere).filteredOn(w -> w.kind() == WallKind.WALL && door.curve().equals(w.curve())).hasSize(2);

        byte[] tooMany = rewrite(archive, campaign -> {
            ArrayNode walls = (ArrayNode) campaign.get("maps").get(0).get("walls");
            ArrayNode bends = (ArrayNode) walls.get(walls.size() - 1).get("bends");
            bends.removeAll();
            for (int i = 0; i < 500; i++) {
                bends.add(i + 1).add(i % 2 * 50);
            }
            JsonNode wall = walls.get(walls.size() - 1);
            for (int i = 0; i < 4; i++) {
                walls.add(((ObjectNode) wall.deepCopy()).putNull("id"));
            }
            return campaign;
        });
        refused(() -> importArchive(new ByteArrayInputStream(tooMany)), HttpStatus.BAD_REQUEST, "straight lines");
    }

    @Test
    void importArchive_wallsAreKeptToTwoDecimals_asTheBoardKeepsThem() throws IOException {
        wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(0, 0, 210, 0, WallKind.WALL, null));
        byte[] archive = rewrite(export(sessionId), campaign -> {
            campaign.get("maps").forEach(map -> map.get("walls").forEach(wall -> ((ObjectNode) wall)
                    .put("x1", 10.123456).put("y1", 20.987654).put("x2", 210.006).put("y2", -3.14159)));
            return campaign;
        });

        // When
        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));

        // Then
        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        WallDto wall = board(snapshots, newGm, imported.sessionId()).maps().getFirst().walls().getFirst();
        assertThat(List.of(wall.x1(), wall.y1(), wall.x2(), wall.y2())).containsExactly(10.12, 20.99, 210.01, -3.14);
    }

    @Test
    void importArchive_objectsFromArchivesMadeBeforeTheyCouldBlockTheViewDoNotBlockIt() throws IOException {
        UUID table = images.store(gm, sessionId, TestImages.png("Table.png"), ImageType.OBJECT);
        UUID objectId = objectCommands.addObject(gm, sessionId, mapId, new AddObjectCommand("Table", table, 140, 175, 2, 1, false, null, null))
                .object().id();
        objectCommands.updateObject(gm, sessionId, mapId, Dtos.updateObject(objectId, "Table", table, 2, 1, false, true, true, false, null, null, null, null, null, null));
        byte[] archive = rewrite(export(sessionId), campaign -> {
            campaign.get("maps").forEach(map -> map.get("objects")
                    .forEach(object -> ((ObjectNode) object).remove("blocksVision")));
            return campaign;
        });

        // When
        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));

        // Then
        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        assertThat(board(snapshots, newGm, imported.sessionId()).maps().getFirst().objects())
                .singleElement().extracting(MapObjectDto::blocksVision).isEqualTo(false);
    }

    @Test
    void importArchive_objectsFromArchivesMadeBeforeTheyCouldBeLockedAreNot() throws IOException {
        UUID objectId = objectCommands.addObject(gm, sessionId, mapId, new AddObjectCommand("Table", null, 140, 175, 2, 1, false, null, null))
                .object().id();
        objectCommands.updateObject(gm, sessionId, mapId, Dtos.updateObject(objectId, "Table", null, 2, 1, false, true, false, false, null, null, null, null, null, true));
        byte[] archive = rewrite(export(sessionId), campaign -> {
            campaign.get("maps").forEach(map -> map.get("objects")
                    .forEach(object -> ((ObjectNode) object).remove("locked")));
            return campaign;
        });

        // When
        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));

        // Then
        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        assertThat(board(snapshots, newGm, imported.sessionId()).maps().getFirst().objects())
                .singleElement().extracting(MapObjectDto::locked).isEqualTo(false);
    }

    @Test
    void objectsFromArchivesMadeBeforeObjectsHadAnOpacityAreSolid() throws IOException {
        UUID objectId = objectCommands.addObject(gm, sessionId, mapId, new AddObjectCommand("Smoke", null, 140, 175, 2, 2, true, null, null))
                .object().id();
        objectCommands.updateObject(gm, sessionId, mapId, Dtos.updateObject(objectId, "Smoke", null, 2, 2, false, true, false, true, null, null, null, 0.3, null, null));
        byte[] archive = rewrite(export(sessionId), campaign -> {
            campaign.get("maps").forEach(map -> map.get("objects")
                    .forEach(object -> ((ObjectNode) object).remove("opacity")));
            return campaign;
        });

        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        assertThat(board(snapshots, newGm, imported.sessionId()).maps().getFirst().objects())
                .singleElement().extracting(MapObjectDto::opacity).isEqualTo(1.0);
    }

    @Test
    void objectsFromArchivesMadeBeforeDarknessAreNotDarkness() throws IOException {
        UUID objectId = objectCommands.addObject(gm, sessionId, mapId, new AddObjectCommand("Darkness", null, 140, 175, 2, 2, true, null, null))
                .object().id();
        objectCommands.updateObject(gm, sessionId, mapId, Dtos.updateObject(objectId, "Darkness", null, 2, 2, false, true, false, true, null, null, 0, null, null, null));
        byte[] archive = rewrite(export(sessionId), campaign -> {
            campaign.get("maps").forEach(map -> map.get("objects")
                    .forEach(object -> ((ObjectNode) object).remove("visionLimit")));
            return campaign;
        });

        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        assertThat(board(snapshots, newGm, imported.sessionId()).maps().getFirst().objects())
                .singleElement().extracting(MapObjectDto::visionLimit).isNull();
    }

    @Test
    void objectsFromArchivesMadeBeforeObjectsHadAColorAreGray() throws IOException {
        objectCommands.addObject(gm, sessionId, mapId, new AddObjectCommand("Pillar", null, 140, 175, 1, 1, true, "#aa3300", null));
        byte[] archive = rewrite(export(sessionId), campaign -> {
            campaign.get("maps").forEach(map -> map.get("objects")
                    .forEach(object -> ((ObjectNode) object).remove("color")));
            return campaign;
        });

        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        assertThat(board(snapshots, newGm, imported.sessionId()).maps().getFirst().objects())
                .singleElement().extracting(MapObjectDto::color).isEqualTo("#808080");
    }

    @Test
    void objectsFromArchivesMadeBeforeRoundObjectsAreRectangles() throws IOException {
        UUID table = images.store(gm, sessionId, TestImages.png("Table.png"), ImageType.OBJECT);
        objectCommands.addObject(gm, sessionId, mapId, new AddObjectCommand("Table", table, 140, 175, 2, 1, false, null, null));
        byte[] archive = rewrite(export(sessionId), campaign -> {
            campaign.get("maps").forEach(map -> map.get("objects")
                    .forEach(object -> ((ObjectNode) object).remove("round")));
            return campaign;
        });

        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        assertThat(board(snapshots, newGm, imported.sessionId()).maps().getFirst().objects())
                .singleElement().satisfies(o -> {
                    assertThat(o.round()).isFalse();
                    assertThat(o.height()).isEqualTo(1);
                });
    }

    @Test
    void wallsFromArchivesMadeBeforeWallsHadAThicknessAreThin_andTheThicknessesTheDefaults() throws IOException {
        wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(0, 0, 210, 0, WallKind.WALL, null, null, null,
                WallThickness.MEDIUM));
        boardSettings.updateSettings(gm, sessionId, new SettingsChange(null, null, null, null, 24, 44));
        byte[] archive = rewrite(export(sessionId), campaign -> {
            campaign.remove(List.of("mediumWallThickness", "thickWallThickness"));
            campaign.get("maps").forEach(map -> map.get("walls")
                    .forEach(wall -> ((ObjectNode) wall).remove("thickness")));
            return campaign;
        });

        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        BoardSnapshot board = board(snapshots, newGm, imported.sessionId());
        assertThat(board.maps().getFirst().walls()).extracting(WallDto::thickness).containsOnly(WallThickness.THIN);
        assertThat(board.settings().mediumWallThickness()).isEqualTo(18);
        assertThat(board.settings().thickWallThickness()).isEqualTo(30);
    }

    @Test
    void theSizeOfTokenPicturesComesBack_256FromArchivesMadeBeforeIt() throws IOException {
        boardSettings.updateSettings(gm, sessionId, SettingsChange.ofTokenPictureSize(512));
        byte[] archive = export(sessionId);
        byte[] older = rewrite(archive, campaign -> {
            campaign.remove("tokenPictureSize");
            return campaign;
        });

        assertThat(tokenPictureSizeOf(importArchive(new ByteArrayInputStream(archive)))).isEqualTo(512);
        assertThat(tokenPictureSizeOf(importArchive(new ByteArrayInputStream(older)))).isEqualTo(256);
    }

    private int tokenPictureSizeOf(SessionInfo imported) {
        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        return board(snapshots, newGm, imported.sessionId()).settings().tokenPictureSize();
    }

    @Test
    void campaignsFromArchivesMadeBeforeTheSafetyCardHaveIt() throws IOException {
        boardSettings.updateSettings(gm, sessionId, new SettingsChange(null, null, null, null, null, null, false));
        byte[] archive = rewrite(export(sessionId), campaign -> {
            campaign.remove("safetyCard");
            return campaign;
        });

        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        assertThat(board(snapshots, newGm, imported.sessionId()).settings().safetyCard()).isTrue();
    }

    @Test
    void tokensComeBackTheirSize_andThoseFromArchivesMadeBeforeSizesAreOneSquare() throws IOException {
        tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.NPC, "Ogre", null, 70, 70,
                "#777777", null, null, null, 2.0));
        tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.NPC, "Rat", null, 35, 35,
                "#777777", null, null, null, 0.5));
        byte[] archive = export(sessionId);
        byte[] before = rewrite(archive, campaign -> {
            campaign.get("maps").forEach(map -> map.get("tokens")
                    .forEach(token -> ((ObjectNode) token).remove("size")));
            return campaign;
        });

        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));
        SessionInfo older = importArchive(new ByteArrayInputStream(before));

        assertThat(board(snapshots, new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM),
                imported.sessionId()).maps().getFirst().tokens()).extracting(TokenDto::label, TokenDto::size)
                .containsExactlyInAnyOrder(tuple("Ogre", 2.0), tuple("Rat", 0.5));
        assertThat(board(snapshots, new ParticipantPrincipal(older.participantId(), older.sessionId(), Role.GM),
                older.sessionId()).maps().getFirst().tokens()).extracting(TokenDto::size).containsOnly(1.0);
    }

    @Test
    void handoutsComeBackWithTheirPictures_thoseForChosenPlayersHidden_andOlderArchivesHaveNone() throws IOException {
        UUID portrait = TestImages.store(images, sessionId, gm.participantId(), "Portrait", ImageType.HANDOUT);
        UUID letter = UUID.randomUUID();
        handoutCommands.add(gm, sessionId, new AddHandoutCommand(letter, "Letter"));
        handoutCommands.update(gm, sessionId, new UpdateHandoutCommand(letter, "Letter", "Dear Sir", "Forged",
                portrait, true, true, List.of()));
        UUID note = UUID.randomUUID();
        handoutCommands.add(gm, sessionId, new AddHandoutCommand(note, "Note to Alice"));
        handoutCommands.update(gm, sessionId, new UpdateHandoutCommand(note, "Note to Alice", "Meet me", "", null,
                true, false, List.of(player.participantId())));
        byte[] archive = export(sessionId);
        byte[] before = rewrite(archive, campaign -> {
            campaign.remove("handouts");
            return campaign;
        });

        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));
        SessionInfo older = importArchive(new ByteArrayInputStream(before));

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        List<HandoutDto> back = board(snapshots, newGm, imported.sessionId()).handouts();
        assertThat(back).extracting(HandoutDto::title, HandoutDto::playerText, HandoutDto::gmText,
                        HandoutDto::revealed, HandoutDto::toAll, HandoutDto::players)
                .containsExactly(tuple("Letter", "Dear Sir", "Forged", true, true, List.of()),
                        tuple("Note to Alice", "Meet me", "", false, false, List.of()));
        assertThat(back.getFirst().imageId()).isNotEqualTo(portrait)
                .isIn(imageNames(newGm, imported.sessionId()).keySet());
        assertThat(back.getLast().imageId()).isNull();
        assertThat(board(snapshots, new ParticipantPrincipal(older.participantId(), older.sessionId(), Role.GM),
                older.sessionId()).handouts()).isEmpty();
    }

    @Test
    void clocksComeBackAsTheyWere_andOlderArchivesHaveNone() throws IOException {
        UUID guards = UUID.randomUUID();
        clockCommands.add(gm, sessionId, new AddClockCommand(guards, "Guards alerted", 6, ClockKind.DANGER, true));
        clockCommands.update(gm, sessionId, new UpdateClockCommand(guards, null, null, null, null, true, true));
        clockCommands.fill(gm, sessionId, guards, new FillClockRequest(4, null, null));
        clockCommands.add(gm, sessionId, new AddClockCommand(UUID.randomUUID(), "Win the Duke's trust", 8,
                ClockKind.PROGRESS, false));
        byte[] archive = export(sessionId);
        byte[] before = rewrite(archive, campaign -> {
            campaign.remove("clocks");
            return campaign;
        });

        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));
        SessionInfo older = importArchive(new ByteArrayInputStream(before));

        assertThat(board(snapshots, new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM),
                imported.sessionId()).clocks())
                .extracting(ClockDto::name, ClockDto::segments, ClockDto::filled, ClockDto::kind, ClockDto::shown,
                        ClockDto::pinned, ClockDto::playersFill)
                .containsExactly(tuple("Guards alerted", 6, 4, ClockKind.DANGER, true, true, true),
                        tuple("Win the Duke's trust", 8, 0, ClockKind.PROGRESS, false, false, false));
        assertThat(board(snapshots, new ParticipantPrincipal(older.participantId(), older.sessionId(), Role.GM),
                older.sessionId()).clocks()).isEmpty();
    }

    @Test
    void theCreatureLibraryComesBackWithItsFormsAndPictures_andOlderArchivesHaveNone() throws IOException {
        UUID portrait = TestImages.store(images, sessionId, gm.participantId(), "Orc", ImageType.TOKEN);
        String form = "type: NPC\nname: Orc\nstats:\n  STY: ${3T6}\ngear:\n  - name: $[vapen]\n";
        CreatureSource source = new CreatureSource(UUID.randomUUID(), "orch normal.yaml");
        campaignCreatures.update(gm, sessionId, new UpdateCreaturesRequest(List.of(
                new CreatureDto(null, "Orc", form, "A brute", 2.0, "#556b2f", portrait, source),
                new CreatureDto(null, "Cultist", "", null, null, "#880000", null, null)), null));
        byte[] archive = export(sessionId);
        byte[] before = rewrite(archive, campaign -> {
            campaign.remove("creatures");
            return campaign;
        });

        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));
        SessionInfo older = importArchive(new ByteArrayInputStream(before));

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        List<CreatureDto> back = campaignCreatures.list(newGm, imported.sessionId());
        assertThat(back).extracting(CreatureDto::name, CreatureDto::form, CreatureDto::description,
                        CreatureDto::size, CreatureDto::color, CreatureDto::source)
                .containsExactly(tuple("Cultist", "", null, 1.0, "#880000", null),
                        tuple("Orc", form, "A brute", 2.0, "#556b2f", source));
        assertThat(back.getFirst().imageId()).isNull();
        assertThat(back.getLast().imageId()).isNotEqualTo(portrait)
                .isIn(imageNames(newGm, imported.sessionId()).keySet());
        assertThat(campaignCreatures.list(new ParticipantPrincipal(older.participantId(), older.sessionId(), Role.GM),
                older.sessionId())).isEmpty();
    }

    /**
     * A creature written without a form (by hand, say) comes back with an empty one, and fields the archive does not
     * know of are left out. The campaign made from an archive links to no table project (the file leaves the links
     * out), so its GM links them again for the forms that roll tables.
     */
    @Test
    void aCreatureWithoutAFormComesBackWithAnEmptyOne_inACampaignLinkingNoProject() throws IOException {
        String owner = "archive-" + UUID.randomUUID() + "@example.com";
        UUID project = generator.create(gm, owner, new GeneratorProjectRequest("Monsters", "", false)).id();
        campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(board(snapshots, gm, sessionId).stats(), null,
                List.of(), List.of(project)), owner);
        campaignCreatures.update(gm, sessionId, new UpdateCreaturesRequest(List.of(
                new CreatureDto(null, "Orch", "name: Orch $[namn]", null, null, "#556b2f", null, null)), null));
        byte[] archive = rewrite(export(sessionId), campaign -> {
            ObjectNode orch = (ObjectNode) campaign.get("creatures").get(0);
            orch.remove("form");
            orch.put("sheet", "an older field");
            return campaign;
        });

        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        assertThat(board(snapshots, newGm, imported.sessionId()).tablesProjectIds()).isEmpty();
        assertThat(campaignCreatures.list(newGm, imported.sessionId()))
                .extracting(CreatureDto::name, CreatureDto::form).containsExactly(tuple("Orch", ""));
    }

    @Test
    void tokensComeBackAsHighAboveTheGround_andThoseFromArchivesMadeBeforeOnTheGround() throws IOException {
        UUID harpy = tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.NPC, "Harpy", null, 70,
                70, "#777777", null, null, null, null)).token().id();
        tokenCommands.setElevation(gm, sessionId, mapId, new SetTokenElevationCommand(harpy, 6));
        tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.NPC, "Worm", null, 35, 35,
                "#777777", null, null, null, null)).token();
        byte[] archive = export(sessionId);
        byte[] before = rewrite(archive, campaign -> {
            campaign.get("maps").forEach(map -> map.get("tokens")
                    .forEach(token -> ((ObjectNode) token).remove("elevation")));
            return campaign;
        });

        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));
        SessionInfo older = importArchive(new ByteArrayInputStream(before));

        assertThat(board(snapshots, new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM),
                imported.sessionId()).maps().getFirst().tokens()).extracting(TokenDto::label, TokenDto::elevation)
                .containsExactlyInAnyOrder(tuple("Harpy", 6), tuple("Worm", 0));
        assertThat(board(snapshots, new ParticipantPrincipal(older.participantId(), older.sessionId(), Role.GM),
                older.sessionId()).maps().getFirst().tokens()).extracting(TokenDto::elevation).containsOnly(0);
    }

    @Test
    void aTokenFurtherFromTheGroundThanAllowedIsRefused() throws IOException {
        tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.NPC, "Harpy", null, 70, 70,
                "#777777", null, null, null, null));
        byte[] archive = rewrite(export(sessionId), campaign -> {
            campaign.get("maps").forEach(map -> map.get("tokens")
                    .forEach(token -> ((ObjectNode) token).put("elevation", 5000)));
            return campaign;
        });

        refused(() -> importArchive(new ByteArrayInputStream(archive)), HttpStatus.BAD_REQUEST, "Above the ground");
    }

    @Test
    void aTokenOfASizeThereIsNoneOfIsRefused() throws IOException {
        tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.NPC, "Ogre", null, 70, 70,
                "#777777", null, null, null, 2.0));
        byte[] archive = rewrite(export(sessionId), campaign -> {
            campaign.get("maps").forEach(map -> map.get("tokens")
                    .forEach(token -> ((ObjectNode) token).put("size", 7)));
            return campaign;
        });

        refused(() -> importArchive(new ByteArrayInputStream(archive)), HttpStatus.BAD_REQUEST, "Size must be");
    }

    @Test
    void wallsFromArchivesMadeBeforeWallsHadEndsOfTheirOwnHaveRoundEnds() throws IOException {
        wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(0, 0, 210, 0, WallKind.WALL, null, null, null,
                WallThickness.MEDIUM, WallCap.SQUARE));
        byte[] archive = rewrite(export(sessionId), campaign -> {
            campaign.get("maps").forEach(map -> map.get("walls").forEach(wall -> ((ObjectNode) wall).remove("cap")));
            return campaign;
        });

        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        assertThat(board(snapshots, newGm, imported.sessionId()).maps().getFirst().walls())
                .extracting(WallDto::thickness, WallDto::cap).containsOnly(tuple(WallThickness.MEDIUM, WallCap.ROUND));
    }

    @Test
    void mapsFromArchivesMadeBeforeBackgroundColorsGetTheDefault() throws IOException {
        maps.setBackgroundColor(gm, sessionId, mapId, new BackgroundColorCommand("#123abc"));
        byte[] archive = rewrite(export(sessionId), campaign -> {
            campaign.get("maps").forEach(map -> ((ObjectNode) map).remove("backgroundColor"));
            return campaign;
        });

        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        assertThat(board(snapshots, newGm, imported.sessionId()).maps().getFirst().backgroundColor())
                .isEqualTo("#2b2d36");
    }

    @Test
    void mapsFromArchivesMadeBeforePlacementAreasGetTheDefaultOnes() throws IOException {
        maps.setPlacementAreas(gm, sessionId, mapId, new PlacementAreasCommand(new AreaDto(70, 70, 140, 140),
                new AreaDto(70, 70, 140, 140), new AreaDto(70, 70, 140, 140)));
        byte[] archive = rewrite(export(sessionId), campaign -> {
            campaign.get("maps").forEach(map -> ((ObjectNode) map).remove(List.of("pcArea", "npcArea", "objectArea")));
            return campaign;
        });

        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        MapBoardDto map = board(snapshots, newGm, imported.sessionId()).maps().getFirst();
        assertThat(map.pcArea()).isNull();
        assertThat(map.npcArea()).isNull();
        assertThat(map.objectArea()).isNull();
    }

    @Test
    void whetherWaysAreExploredComesBack_onForMapsFromArchivesMadeBeforeTheOption() throws IOException {
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, true, false));
        byte[] archive = export(sessionId);
        byte[] before = rewrite(archive, campaign -> {
            campaign.get("maps").forEach(map -> ((ObjectNode) map).remove("exploreAlongWay"));
            return campaign;
        });

        assertThat(firstMapOf(importArchive(new ByteArrayInputStream(archive))).exploreAlongWay()).isFalse();
        assertThat(firstMapOf(importArchive(new ByteArrayInputStream(before))).exploreAlongWay()).isTrue();
    }

    private MapBoardDto firstMapOf(SessionInfo imported) {
        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        return board(snapshots, newGm, imported.sessionId()).maps().getFirst();
    }

    @Test
    void mapsFromArchivesMadeBeforeDefaultVisionGetSixSquares() throws IOException {
        maps.setDefaultVision(gm, sessionId, mapId, new DefaultVisionCommand(12));
        byte[] archive = rewrite(export(sessionId), campaign -> {
            campaign.get("maps").forEach(map -> ((ObjectNode) map).remove("defaultVisionRadius"));
            return campaign;
        });

        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        assertThat(board(snapshots, newGm, imported.sessionId()).maps().getFirst().defaultVisionRadius())
                .isEqualTo(6);
    }

    @Test
    void mapsFromArchivesMadeBeforeTurnsDoNotTrackThem() throws IOException {
        UUID orc = tokenCommands.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.NPC, "Orc", null, 35, 35,
                "#00ff00", null, null)).token().id();
        turnTracker.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(true));
        turnTracker.setTurn(gm, sessionId, mapId, new SetTurnCommand(3));
        turnTracker.setActed(gm, sessionId, mapId, new SetActedCommand(orc, true));
        byte[] archive = rewrite(export(sessionId), campaign -> {
            campaign.get("maps").forEach(map -> {
                ((ObjectNode) map).remove(List.of("turnsEnabled", "turn"));
                map.get("tokens").forEach(token -> ((ObjectNode) token).remove("acted"));
            });
            return campaign;
        });

        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        MapBoardDto map = board(snapshots, newGm, imported.sessionId()).maps().getFirst();
        assertThat(map.turnsEnabled()).isFalse();
        assertThat(map.turn()).isEqualTo(1);
        assertThat(map.tokens()).extracting(TokenDto::acted).containsOnly(false);
    }

    @Test
    void statesComeBackWithTheirTokensByName() throws IOException {
        UUID orc = tokenCommands.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.NPC, "Orc", null, 35, 35,
                "#00ff00", null, null)).token().id();
        List<CampaignStateDto> defaults = campaignStates.list(sessionId);
        List<CampaignStateDto> edited = new java.util.ArrayList<>(defaults);
        edited.add(Dtos.campaignState(null, "Burning", "burning", true));
        CampaignStateDto burning = campaignStates.update(gm, sessionId, new UpdateCampaignStatesRequest(edited))
                .getFirst().states().getLast();
        turnTracker.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(true));
        turnTracker.setStatesEnabled(gm, sessionId, mapId, new StatesCommand(true, null));
        turnTracker.setTokenState(gm, sessionId, mapId, new SetTokenStateCommand(orc, burning.id(), true, 3));
        turnTracker.setTokenState(gm, sessionId, mapId, new SetTokenStateCommand(orc, defaults.get(1).id(), true, null));

        SessionInfo imported = importArchive(new ByteArrayInputStream(export(sessionId)));

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        var snapshot = board(snapshots, newGm, imported.sessionId());
        assertThat(snapshot.states()).extracting(CampaignStateDto::name)
                .containsExactly("Stunned", "Prone", "Blind", "Paralyzed", "Disarmed", "Off balance", "Dead", "Burning");
        Map<UUID, String> names = new LinkedHashMap<>();
        snapshot.states().forEach(s -> names.put(s.id(), s.name()));
        MapBoardDto map = snapshot.maps().getFirst();
        assertThat(map.statesEnabled()).isTrue();
        assertThat(map.tokens().getFirst().states())
                .extracting(s -> names.get(s.stateId()) + ":" + s.turnsLeft())
                .containsExactly("Burning:3", "Prone:null");
    }

    @Test
    void campaignsFromArchivesMadeBeforeStatesGetTheDefaults() throws IOException {
        byte[] archive = rewrite(export(sessionId), campaign -> {
            campaign.remove("states");
            campaign.get("maps").forEach(map -> {
                ((ObjectNode) map).remove("statesEnabled");
                map.get("tokens").forEach(token -> ((ObjectNode) token).remove("states"));
            });
            return campaign;
        });

        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        var snapshot = board(snapshots, newGm, imported.sessionId());
        assertThat(snapshot.states()).extracting(CampaignStateDto::name)
                .containsExactly("Stunned", "Prone", "Blind", "Paralyzed", "Disarmed", "Off balance", "Dead");
        assertThat(snapshot.maps().getFirst().statesEnabled()).isFalse();
    }

    @Test
    void whetherAStateLetsTokensActComesBackAndOlderArchivesGoByTheIcon() throws IOException {
        List<CampaignStateDto> edited = campaignStates.list(sessionId).stream()
                .map(s -> s.name().equals("Prone")
                        ? new CampaignStateDto(s.id(), s.name(), s.icon(), s.hasDuration(), false) : s)
                .toList();
        campaignStates.update(gm, sessionId, new UpdateCampaignStatesRequest(edited));
        byte[] archive = export(sessionId);
        byte[] older = rewrite(archive, campaign -> {
            campaign.get("states").forEach(state -> ((ObjectNode) state).remove("mayAct"));
            return campaign;
        });

        assertThat(noActionStates(archive)).containsExactly("Stunned", "Prone", "Paralyzed", "Dead");
        assertThat(noActionStates(older)).containsExactly("Stunned", "Paralyzed", "Dead");
    }

    private List<String> noActionStates(byte[] archive) {
        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));
        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        return board(snapshots, newGm, imported.sessionId()).states().stream()
                .filter(s -> !s.mayAct()).map(CampaignStateDto::name).toList();
    }

    @Test
    void hitPointSettingsComeBackInTheirOrder() throws IOException {
        hitLocations.update(gm, sessionId, Dtos.hitPoints(true, true, false, 12, List.of(
                Dtos.hitLocation(null, "Tail", 1, 2),
                new HitLocationDto(null, "Body", RollRange.only(3, 12), new HitLocationDto.Box(1, 2, 3, 4.5))), true,
                new HitLocationDto.Box(5.5, 0, 2, 1.5)));

        SessionInfo imported = importArchive(new ByteArrayInputStream(export(sessionId)));

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        HitPointsDto hitPoints = board(snapshots, newGm, imported.sessionId()).hitPoints();
        assertThat(hitPoints.enabled()).isTrue();
        assertThat(hitPoints.totalHpUsed()).isTrue();
        assertThat(hitPoints.hitLocationsUsed()).isFalse();
        assertThat(Dtos.die(Dtos.defaultTable(hitPoints))).isEqualTo(12);
        assertThat(Dtos.defaultTable(hitPoints).locations())
                .extracting(l -> l.name() + " " + Dtos.range(l))
                .containsExactly("Tail 1-2", "Body 3-12");
        assertThat(Dtos.defaultTable(hitPoints).locations()).extracting(HitLocationDto::box)
                .containsExactly(null, new HitLocationDto.Box(1, 2, 3, 4.5));
        assertThat(Dtos.defaultTable(hitPoints).locations()).extracting(HitLocationDto::number)
                .containsExactly(8, 9); // after 1-7
        assertThat(hitPoints.locationsReduceTotal()).isTrue();
        assertThat(Dtos.defaultTable(hitPoints).totalBox()).isEqualTo(new HitLocationDto.Box(5.5, 0, 2, 1.5));
    }

    @Test
    void hitLocationTablesComeBackWithTheSheetsOnThemAndTheirHpAtOtherTables() throws IOException {
        HitLocationTableDto humanoid = Dtos.defaultTable(board(snapshots, gm, sessionId).hitPoints());
        HitLocationTableDto beast = new HitLocationTableDto(null, "Beast", HitRoll.only(6), List.of(
                new HitLocationDto(null, "Hind legs", RollRange.only(1, 3), null, 1),
                new HitLocationDto(null, "Head", RollRange.only(4, 6), null, 2)),
                new HitLocationDto.Box(0, 0, 1, 1));
        hitLocations.update(gm, sessionId, Dtos.hitPoints(true, true, true, List.of(humanoid, beast), false, false));
        UUID wolf = tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.NPC, "Wolf", null, 35, 35,
                "#777777", null, null, Dtos.sheetInput(Map.of(), Map.of(), new SheetInput.Hp(10, Map.of("7", 4))), null))
                .token().id();
        UUID head = humanoid.locations().getLast().id();
        characterSheets.setCurrentHp(gm, sessionId, wolf, new SetCurrentHpRequest(head, 2));
        characterSheets.replace(gm, sessionId, wolf, Dtos.sheetInput(Map.of(), Map.of(),
                new SheetInput.Hp(10, Map.of("2", 3), null, null, "Beast")));

        SessionInfo imported = importArchive(new ByteArrayInputStream(export(sessionId)));

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        var snapshot = board(snapshots, newGm, imported.sessionId());
        assertThat(snapshot.hitPoints().tables()).extracting(HitLocationTableDto::name, Dtos::die,
                HitLocationTableDto::totalBox).containsExactly(
                tuple("Humanoid", 20, humanoid.totalBox()), tuple("Beast", 6, new HitLocationDto.Box(0, 0, 1, 1)));
        UUID copy = snapshot.maps().getFirst().tokens().stream().filter(t -> t.label().equals("Wolf")).findFirst()
                .orElseThrow().id();
        CharacterSheetDto sheet = characterSheets.get(newGm, imported.sessionId(), copy);
        assertThat(sheet.tableId()).isEqualTo(snapshot.hitPoints().tables().getLast().id());
        assertThat(sheet.locations()).extracting(CharacterSheetDto.LocationHp::max).containsExactly(3);

        CharacterSheetDto back = characterSheets.replace(newGm, imported.sessionId(), copy, Dtos.sheetInput(Map.of(),
                Map.of(), new SheetInput.Hp(10, Map.of("7", 4), null, null, "Humanoid"))).sheetFor(newGm);
        assertThat(back.locations()).extracting(CharacterSheetDto.LocationHp::max, CharacterSheetDto.LocationHp::current)
                .containsExactly(tuple(4, 2));
    }

    @Test
    void hitLocationTablesComeBackWithTheirRolls_eachLocationWithItsRangeOfEachOrNone() throws IOException {
        HitLocationTableDto humanoid = Dtos.defaultTable(board(snapshots, gm, sessionId).hitPoints());
        List<HitRoll> rolls = List.of(new HitRoll("Melee", 20), new HitRoll("Missile", 6));
        List<HitLocationDto> locations = List.of(
                new HitLocationDto(null, "Legs", List.of(new RollRange(1, 10), new RollRange(1, 2)), null, 1),
                new HitLocationDto(null, "Body", Arrays.asList(new RollRange(11, 18), null), null, 2),
                new HitLocationDto(null, "Head", List.of(new RollRange(19, 20), new RollRange(3, 6)), null, 3));
        hitLocations.update(gm, sessionId, Dtos.hitPoints(true, true, true, List.of(new HitLocationTableDto(
                humanoid.id(), "Humanoid", rolls, locations, null)), false, false));

        SessionInfo imported = importArchive(new ByteArrayInputStream(export(sessionId)));

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        HitLocationTableDto table = Dtos.defaultTable(board(snapshots, newGm, imported.sessionId()).hitPoints());
        assertThat(table.rolls()).isEqualTo(rolls);
        assertThat(table.locations()).extracting(HitLocationDto::rolls)
                .isEqualTo(locations.stream().map(HitLocationDto::rolls).toList());
    }

    @Test
    void archivesMadeBeforeSeveralRollsGetTheDieAsOneMeleeRoll() throws IOException {
        byte[] archive = rewrite(export(sessionId), campaign -> {
            ObjectNode table = (ObjectNode) campaign.get("hitPoints").get("tables").get(0);
            table.remove("rolls");
            table.put("die", 12);
            toOldRanges(table.get("locations"));
            return campaign;
        });

        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        HitLocationTableDto table = Dtos.defaultTable(board(snapshots, newGm, imported.sessionId()).hitPoints());
        assertThat(table.rolls()).containsExactly(new HitRoll("Melee", 12));
        assertThat(table.locations()).extracting(Dtos::range)
                .containsExactly("1-1", "2-2", "3-3", "4-4", "5-5", "6-6", "7-7");
    }

    /**
     * Puts the locations of an archive back in the form before several rolls: each its one range, the first 1..1, the
     * next 2..2, and so on.
     */
    private static void toOldRanges(JsonNode locations) {
        for (int i = 0; i < locations.size(); i++) {
            ObjectNode location = (ObjectNode) locations.get(i);
            location.remove("rolls");
            location.put("rollFrom", i + 1);
            location.put("rollTo", i + 1);
        }
    }

    @Test
    void archivesMadeBeforeTablesGetTheirLocationsAsTheHumanoidTable() throws IOException {
        byte[] archive = rewrite(export(sessionId), campaign -> {
            ObjectNode hitPoints = (ObjectNode) campaign.get("hitPoints");
            JsonNode table = hitPoints.get("tables").get(0);
            hitPoints.put("die", 24);
            hitPoints.set("locations", table.get("locations"));
            toOldRanges(hitPoints.get("locations"));
            hitPoints.set("totalBox", table.get("totalBox"));
            hitPoints.remove("tables");
            return campaign;
        });

        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        HitPointsDto hitPoints = board(snapshots, newGm, imported.sessionId()).hitPoints();
        assertThat(hitPoints.tables()).extracting(HitLocationTableDto::name).containsExactly("Humanoid");
        assertThat(Dtos.die(Dtos.defaultTable(hitPoints))).isEqualTo(24);
        assertThat(Dtos.defaultTable(hitPoints).locations()).hasSize(7);
        assertThat(Dtos.defaultTable(hitPoints).totalBox()).isEqualTo(HitLocations.DEFAULT_TOTAL_BOX);
    }

    @Test
    void theSheetLayoutComesBack_andArchivesWithoutOneGetTheDefault() throws IOException {
        campaignSkills.update(gm, sessionId, Dtos.updateCampaignSkills(List.of(
                new CampaignSkillDto(null, "Combat", true), new CampaignSkillDto(null, "Dodge", false))));
        SheetLayoutNode layout = SheetLayoutNode.box("sheet", SheetLayoutNode.COLUMN, List.of(
                SheetLayoutNode.box("top", SheetLayoutNode.ROW, List.of(
                        SheetLayoutNode.part("cb", "skills:Combat").toBuilder()
                                .width(new SheetLayoutNode.Size("fixed", 240)).build(),
                        SheetLayoutNode.part("hp", "hp").toBuilder().weight(2).build()))
                        .toBuilder().title("Body").frame("filled").gap("small").build(),
                SheetLayoutNode.builder().id("h").kind("text").text("Arms").style("heading").build(),
                SheetLayoutNode.builder().id("d").kind("divider").build(),
                SheetLayoutNode.part("wp", "weapons"),
                SheetLayoutNode.part("str", "stat:STR"),
                SheetLayoutNode.part("st", "stats").toBuilder().order(List.of("CHA", "STR")).build()));
        SheetLayoutNode panel = SheetLayoutNode.box("p", SheetLayoutNode.ROW, List.of(
                SheetLayoutNode.part("phx", "hp"), SheetLayoutNode.part("pcb", "skills:Combat")));
        sheetLayouts.update(gm, sessionId, layout, panel);

        SessionInfo imported = importArchive(new ByteArrayInputStream(export(sessionId)));
        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        assertThat(board(snapshots, newGm, imported.sessionId()).sheetLayout()).isEqualTo(layout);
        assertThat(board(snapshots, newGm, imported.sessionId()).sheetPanelLayout()).isEqualTo(panel);

        SessionInfo older = importArchive(new ByteArrayInputStream(rewrite(export(sessionId), campaign -> {
            campaign.remove("sheetLayout");
            campaign.remove("sheetPanelLayout");
            return campaign;
        })));
        ParticipantPrincipal olderGm = new ParticipantPrincipal(older.participantId(), older.sessionId(), Role.GM);
        assertThat(board(snapshots, olderGm, older.sessionId()).sheetLayout()).isNull();
        assertThat(board(snapshots, olderGm, older.sessionId()).sheetPanelLayout()).isNull();
    }

    @Test
    void anArchiveWhoseSheetLayoutPlacesAMissingSkillGroupIsRefused() throws IOException {
        sheetLayouts.update(gm, sessionId, SheetLayoutNode.box("sheet", SheetLayoutNode.COLUMN,
                List.of(SheetLayoutNode.part("st", "stats"))), null);
        byte[] archive = rewrite(export(sessionId), campaign -> {
            ObjectNode part = (ObjectNode) campaign.get("sheetLayout").get("children").get(0);
            part.put("part", "skills:Lore");
            return campaign;
        });

        refused(() -> importArchive(new ByteArrayInputStream(archive)), HttpStatus.BAD_REQUEST, "no part skills:Lore");
    }

    @Test
    void statsAndSheetsComeBackWithTheirCurrentHp() throws IOException {
        List<CampaignStatDto> stats = new ArrayList<>(board(snapshots, gm, sessionId).stats());
        stats.set(0, new CampaignStatDto(stats.getFirst().id(), "Might", "MIG"));
        campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(stats, StatModifierStyle.CHEVRON,
                List.of(new se.eris.rrpg.remoterpg.domain.DerivedValue("Bonus", "weapons", "$MIG > 12 ? '+1' : ''")), null), null);
        campaignSkills.update(gm, sessionId, new UpdateCampaignSkillsRequest(List.of(
                new CampaignSkillDto(null, "Combat", true), new CampaignSkillDto(null, "Dodge", false)), true));
        HitLocationTableDto hp = Dtos.defaultTable(board(snapshots, gm, sessionId).hitPoints());
        hitLocations.update(gm, sessionId, Dtos.hitPoints(true, true, true, Dtos.die(hp), hp.locations(), false, null,
                true));
        UUID charisma = stats.getLast().id();
        List<GearDto> library = campaignGears.update(gm, sessionId, new UpdateCampaignGearRequest(List.of(
                new GearDto(null, "Dragonskin", null, DRAGONSKIN_ARMOR, List.of(new GearEffects.StatChange(charisma, -4)),
                        List.of(new GearEffects.SkillChange("Dodge", -10))),
                Dtos.gear(null, "Axe", null, null, null, null, true, "2D6", null, 20)))).gear();
        GearDto dragonskin = library.getFirst();
        Map<String, Integer> statValues = new LinkedHashMap<>();
        statValues.put("MIG", 13);
        statValues.put("POW", 9);
        UUID orc = tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.NPC, "Sheet orc", null, 35, 35,
                "#00ff00", null, null, Dtos.sheetInput(statValues, Map.of("Dodge", 40),
                Dtos.sheetInputHp(12, Map.of("Head", 4), 1, Map.of("Head", 2)), Map.of("Dodge", 3)), null)).token().id();
        GearDto worn = characterSheets.setGear(gm, sessionId, orc, Dtos.sheetGear(dragonskin.id(), null, null))
                .sheet().sheet().gear().getFirst();
        characterSheets.setGear(gm, sessionId, orc, Dtos.sheetGear(null, worn.id(), false));
        GearDto axe = characterSheets.setGear(gm, sessionId, orc, Dtos.sheetGear(library.get(1).id(), null, null))
                .sheet().sheet().gear().get(1);
        characterSheets.setGear(gm, sessionId, orc, new SheetGearRequest(null, axe.id(), null, null, 13));
        UUID head = hp.locations().stream().filter(l -> l.name().equals("Head")).findFirst().orElseThrow().id();
        characterSheets.setCurrentHp(gm, sessionId, orc, new SetCurrentHpRequest(head, -1));
        characterSheets.setExperience(gm, sessionId, orc, Dtos.setExperience("dodge", 2));
        characterSheets.setStatModifier(gm, sessionId, orc,
                new SetStatModifierRequest(stats.getFirst().id(), -4));

        SessionInfo imported = importArchive(new ByteArrayInputStream(export(sessionId)));

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        var snapshot = board(snapshots, newGm, imported.sessionId());
        assertThat(snapshot.stats()).extracting(CampaignStatDto::abbreviation)
                .containsExactly("MIG", "AGI", "CON", "SIZ", "INT", "POW", "CHA");
        assertThat(snapshot.skills()).extracting(CampaignSkillDto::name, CampaignSkillDto::group)
                .containsExactly(tuple("Combat", true), tuple("Dodge", false));
        TokenDto copy = snapshot.maps().stream().flatMap(m -> m.tokens().stream())
                .filter(t -> t.label().equals("Sheet orc")).findFirst().orElseThrow();
        assertThat(copy.wounds()).extracting(WoundDto::name, WoundDto::down).containsExactly(tuple("Head", true));
        assertThat(copy.weapons()).containsExactly(new WeaponDto("Axe", "2D6", 13, 20, null));
        CharacterSheetDto sheet = characterSheets.get(newGm, imported.sessionId(), copy.id());
        assertThat(sheet.stats()).extracting(CharacterSheetDto.StatValue::value).containsExactly(13, 9);
        assertThat(sheet.stats()).extracting(CharacterSheetDto.StatValue::modifier).containsExactly(-4, 0);
        assertThat(sheet.stats().getFirst().statId()).isEqualTo(snapshot.stats().getFirst().id());
        assertThat(snapshot.trackExperience()).isTrue();
        assertThat(snapshot.statModifierStyle()).isEqualTo(StatModifierStyle.CHEVRON);
        assertThat(snapshot.derivedValues()).containsExactly(
                new se.eris.rrpg.remoterpg.domain.DerivedValue("Bonus", "weapons", "$MIG > 12 ? '+1' : ''"));
        assertThat(characterSheets.get(newGm, imported.sessionId(), copy.id()).values())
                .extracting(CharacterSheetDto.Value::value).containsExactly(""); // 13 - 4
        assertThat(sheet.skills()).containsExactly(new CharacterSheetDto.Skill("Dodge", 40, 3, 2));
        assertThat(sheet.total()).isEqualTo(new CharacterSheetDto.Hp(12, 12));
        assertThat(sheet.locations()).extracting(CharacterSheetDto.LocationHp::max, CharacterSheetDto.LocationHp::current,
                CharacterSheetDto.LocationHp::ap).containsExactly(tuple(4, -1, 2));
        assertThat(sheet.totalAp()).isEqualTo(1);
        assertThat(snapshot.hitPoints().armorEnabled()).isTrue();
        UUID newCharisma = snapshot.stats().getLast().id();
        GearDto expected = new GearDto(null, "Dragonskin", null, DRAGONSKIN_ARMOR,
                List.of(new GearEffects.StatChange(newCharisma, -4)), List.of(new GearEffects.SkillChange("Dodge", -10)));
        assertThat(snapshot.gear()).usingRecursiveFieldByFieldElementComparatorIgnoringFields("id")
                .containsExactly(expected, Dtos.gear(null, "Axe", null, null, null, null, true, "2D6", null, 20));
        assertThat(sheet.gear()).usingRecursiveFieldByFieldElementComparatorIgnoringFields("id")
                .containsExactly(new GearDto(null, "Dragonskin", false, DRAGONSKIN_ARMOR, expected.stats(),
                        expected.skills()), Dtos.gear(null, "Axe", true, null, null, null, true, "2D6", 13, 20));
    }

    private static final List<GearEffects.ArmorChange> DRAGONSKIN_ARMOR = List.of(
            new GearEffects.ArmorChange(null, 2), new GearEffects.ArmorChange(3, 6), new GearEffects.ArmorChange(4, 6));

    @Test
    void theRollButtonAndWhereHitLocationsAreRolledComeBack_andArchivesWithoutThemRollInTheLog() throws IOException {
        HitLocationTableDto humanoid = Dtos.defaultTable(board(snapshots, gm, sessionId).hitPoints());
        HitLocationDto.Box corner = new HitLocationDto.Box(6, 0, 2, 2);
        hitLocations.update(gm, sessionId, new HitPointsDto(true, true, true, List.of(new HitLocationTableDto(
                humanoid.id(), humanoid.name(), humanoid.rolls(), humanoid.locations(), humanoid.totalBox(), corner)),
                false, false, false));
        byte[] archive = export(sessionId);

        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));
        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        HitPointsDto hitPoints = board(snapshots, newGm, imported.sessionId()).hitPoints();
        assertThat(Dtos.defaultTable(hitPoints).rollBox()).isEqualTo(corner);
        assertThat(hitPoints.hitRollsInLog()).isFalse();

        byte[] older = rewrite(archive, campaign -> {
            ObjectNode settings = (ObjectNode) campaign.get("hitPoints");
            settings.remove("hitRollsInLog");
            settings.get("tables").forEach(table -> ((ObjectNode) table).remove("rollBox"));
            return campaign;
        });
        SessionInfo fromOlder = importArchive(new ByteArrayInputStream(older));
        ParticipantPrincipal olderGm = new ParticipantPrincipal(fromOlder.participantId(), fromOlder.sessionId(), Role.GM);
        HitPointsDto olderHitPoints = board(snapshots, olderGm, fromOlder.sessionId()).hitPoints();
        assertThat(Dtos.defaultTable(olderHitPoints).rollBox()).isNull();
        assertThat(olderHitPoints.hitRollsInLog()).isTrue();
    }

    @Test
    void campaignsFromArchivesMadeBeforeHitPointsGetTheDefaultLocations() throws IOException {
        byte[] archive = rewrite(export(sessionId), campaign -> {
            campaign.remove("hitPoints");
            return campaign;
        });

        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        HitPointsDto hitPoints = board(snapshots, newGm, imported.sessionId()).hitPoints();
        assertThat(hitPoints.enabled()).isFalse();
        assertThat(hitPoints.totalHpUsed()).isTrue();
        assertThat(hitPoints.hitLocationsUsed()).isTrue();
        assertThat(Dtos.die(Dtos.defaultTable(hitPoints))).isEqualTo(HitLocations.DEFAULT_DIE);
        assertThat(Dtos.defaultTable(hitPoints).locations()).extracting(HitLocationDto::name)
                .containsExactly("Right leg", "Left leg", "Abdomen", "Chest", "Right arm", "Left arm", "Head");
    }

    @Test
    void invalidValuesAreRejectedAndNothingIsCreated() throws IOException {
        long before = sessionRepository.count();
        byte[] archive = rewrite(export(sessionId), campaign -> campaign.put("doorThickness", 999));

        refused(() -> importArchive(new ByteArrayInputStream(archive)), HttpStatus.BAD_REQUEST, "door thickness");
        assertThat(sessionRepository.count()).isEqualTo(before);
    }

    @Test
    void anArchiveWithAFileNameThatIsNotUtf8IsRefused_ratherThanFailing() throws IOException {
        // A ZIP written with another character set, without the flag that says its names are UTF-8.
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(out, StandardCharsets.ISO_8859_1)) {
            zip.putNextEntry(new ZipEntry("Ölstyrka.png"));
            zip.write(new byte[]{1, 2, 3});
            zip.closeEntry();
        }

        refused(() -> importArchive(new ByteArrayInputStream(out.toByteArray())),
                HttpStatus.BAD_REQUEST, "The file is not a valid campaign archive");
    }

    @Test
    void theCampaignFileMayBeJson5() throws IOException {
        Map<String, byte[]> entries = unzip(export(sessionId));
        String campaign = new String(entries.remove("campaign.json"), StandardCharsets.UTF_8).strip();
        String edited = "// edited by hand\n" + campaign.substring(0, campaign.length() - 1) + ",}";
        entries.put("campaign.json5", edited.getBytes(StandardCharsets.UTF_8));

        SessionInfo imported = importArchive(new ByteArrayInputStream(zip(entries)));

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        assertThat(board(snapshots, newGm, imported.sessionId()).maps())
                .hasSameSizeAs(board(snapshots, gm, sessionId).maps());
    }

    @Test
    void anArchiveWithBothCampaignFilesIsRejected() throws IOException {
        Map<String, byte[]> entries = unzip(export(sessionId));
        entries.put("campaign.json5", entries.get("campaign.json"));

        refused(() -> importArchive(new ByteArrayInputStream(zip(entries))),
                HttpStatus.BAD_REQUEST, "both campaign.json and campaign.json5");
    }

    @Test
    void anImageMissingFromTheArchiveIsRejected() throws IOException {
        TestImages.storeBackground(images, gm, sessionId);
        Map<String, byte[]> entries = unzip(export(sessionId));
        entries.keySet().removeIf(name -> name.startsWith("images/"));

        refused(() -> importArchive(new ByteArrayInputStream(zip(entries))),
                HttpStatus.BAD_REQUEST, "lacks the image file");
    }

    @Test
    void anImageLargerThanTheServerDecodesIsRejected() throws IOException {
        TestImages.storeBackground(images, gm, sessionId);
        Map<String, byte[]> entries = unzip(export(sessionId));
        entries.replaceAll((name, data) -> name.startsWith("images/")
                ? TestImages.pngOfSize(100, ImageService.MAX_SIDE + 1) : data);

        refused(() -> importArchive(new ByteArrayInputStream(zip(entries))),
                HttpStatus.BAD_REQUEST, "at most " + ImageService.MAX_SIDE + " pixels");
    }

    @Test
    void aGifLargerThanABrowserDrawsInTimeIsRejected() throws IOException {
        TestImages.storeBackground(images, gm, sessionId);
        Map<String, byte[]> entries = unzip(export(sessionId));
        String file = entries.keySet().stream().filter(name -> name.startsWith("images/")).findFirst().orElseThrow();
        entries.replaceAll((name, data) -> name.startsWith("images/")
                ? TestImages.gifOfSize(100, ImageService.MAX_ANIMATED_SIDE + 1) : data);

        refused(() -> importArchive(new ByteArrayInputStream(zip(entries))),
                HttpStatus.BAD_REQUEST, "The picture \"m\" (" + file + ") may be at most "
                        + ImageService.MAX_ANIMATED_SIDE + " pixels");
    }

    /** The pictures are read one at a time from the archive; together they still count towards the unpacked limit. */
    @Test
    void manyImagesAreImportedOneAtATime() throws IOException {
        for (int i = 0; i < 20; i++) {
            images.store(gm, sessionId, TestImages.png("Picture " + i + ".png"), ImageType.TOKEN);
        }

        SessionInfo imported = importArchive(new ByteArrayInputStream(export(sessionId)));

        assertThat(images.list(imported.sessionId())).hasSize(20);
    }

    @Test
    void aFileThatIsNotAnArchiveIsRejected() {
        refused(() -> importArchive(new ByteArrayInputStream("hello".getBytes())),
                HttpStatus.BAD_REQUEST, "The file is not a valid campaign archive");
    }

    @Test
    void fileNamesKeepLettersAndReplaceTheRest() {
        assertThat(ArchiveService.fileName("Tomb of Annihilation: Part 1/2")).isEqualTo("Tomb of Annihilation_ Part 1_2.rrpg.zip");
        assertThat(ArchiveService.fileName("Örebro")).isEqualTo("Örebro.rrpg.zip");
        assertThat(ArchiveService.fileName("???")).isEqualTo("_.rrpg.zip");
    }

    // ---- helpers ----

    @Test
    void sheetFieldsAndTheirValuesGoWithTheCampaign() throws IOException {
        se.eris.rrpg.remoterpg.domain.SheetField race = new se.eris.rrpg.remoterpg.domain.SheetField("ras", "Ras",
                List.of("Alv", "Dvärg"));
        se.eris.rrpg.remoterpg.domain.SheetField sight = new se.eris.rrpg.remoterpg.domain.SheetField("syn", null,
                null, se.eris.rrpg.remoterpg.domain.SheetField.Type.NUMBER);
        List<CampaignStatDto> stats = board(snapshots, gm, sessionId).stats();
        campaignStats.update(gm, sessionId, new UpdateCampaignStatsRequest(stats, null,
                List.of(new se.eris.rrpg.remoterpg.domain.DerivedValue("Folk", "stats", "$ras ?? '-'")), null,
                List.of(race, sight)), null);
        UUID elf = tokenCommands.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.PC, "Elf", null, 105,
                105, "#ff0000", null, null)).token().id();
        characterSheets.replace(gm, sessionId, elf, new SheetInput(Map.of(), Map.of(), null, null, null, null, null,
                null, Map.of("ras", "Alv", "syn", "+2")));

        SessionInfo imported = importArchive(new ByteArrayInputStream(export(sessionId)));

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        var snapshot = board(snapshots, newGm, imported.sessionId());
        assertThat(snapshot.fields()).containsExactly(race, sight);
        TokenDto copy = snapshot.maps().stream().flatMap(m -> m.tokens().stream())
                .filter(t -> t.label().equals("Elf")).findFirst().orElseThrow();
        CharacterSheetDto sheet = characterSheets.get(newGm, imported.sessionId(), copy.id());
        assertThat(sheet.fields()).isEqualTo(Map.of("ras", "Alv", "syn", "+2"));
        assertThat(sheet.values()).extracting(CharacterSheetDto.Value::value).containsExactly("Alv");
    }

    @Test
    void theTestsComeBackWithTheCampaign_theDefaultsFromAnArchiveMadeBeforeThem() throws IOException {
        TestRules dnd = new TestRules("d20 + $value + $mod", "", "d20", "", TestRules.Compare.AT_LEAST,
                List.of(new TestRules.Level("Natural 20", "$dice == 20", null),
                        new TestRules.Level("", "$dice == 1", false, new TestRules.Check("d20", "10"),
                                TestRules.ConfirmedBy.FAILURE)),
                List.of(new TestRules.Difficulty("No DC", "", null),
                        new TestRules.Difficulty("Heroic (DC 25)", "25", new TestRules.Check("d20", "$value"))));
        campaignTests.update(gm, sessionId, dnd);
        byte[] archive = export(sessionId);

        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));
        SessionInfo older = importArchive(new ByteArrayInputStream(rewrite(archive, campaign -> {
            campaign.remove("tests");
            return campaign;
        })));

        assertThat(board(snapshots, new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM),
                imported.sessionId()).settings().tests()).isEqualTo(dnd);
        assertThat(board(snapshots, new ParticipantPrincipal(older.participantId(), older.sessionId(), Role.GM),
                older.sessionId()).settings().tests()).isEqualTo(TestRules.DEFAULT);
    }

    @Test
    void theDistancesComeBackWithTheCampaign_theDefaultsFromAnArchiveMadeBeforeThem() throws IOException {
        Distances feet = new Distances(new SquareScale(5.0, "ft"), Distances.Diagonals.ALTERNATE,
                Distances.Cones.DEGREES_90);
        boardSettings.updateDistances(gm, sessionId, feet);
        maps.setScale(gm, sessionId, mapId, new MapScaleCommand(new SquareScale(1.0, "mi")));
        byte[] archive = export(sessionId);

        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));
        SessionInfo older = importArchive(new ByteArrayInputStream(rewrite(archive, campaign -> {
            campaign.remove("distances");
            ((ObjectNode) campaign.get("maps").get(0)).remove("scale");
            return campaign;
        })));

        var copy = board(snapshots, new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM),
                imported.sessionId());
        assertThat(copy.settings().distances()).isEqualTo(feet);
        assertThat(copy.maps().getFirst().scale()).isEqualTo(new SquareScale(1.0, "mi"));
        var old = board(snapshots, new ParticipantPrincipal(older.participantId(), older.sessionId(), Role.GM),
                older.sessionId());
        assertThat(old.settings().distances()).isEqualTo(Distances.DEFAULT);
        assertThat(old.maps().getFirst().scale()).isNull();
    }

    @Test
    void aMapsTokenPlacementComesBackWithIt_theCampaignsForAMapFromAnArchiveMadeBeforeMapsHadOne()
            throws IOException {
        maps.setTokenSnap(gm, sessionId, mapId, new MapTokenSnapCommand(TokenSnap.GRID));
        byte[] archive = export(sessionId);

        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));
        SessionInfo older = importArchive(new ByteArrayInputStream(rewrite(archive, campaign -> {
            ((ObjectNode) campaign.get("maps").get(0)).remove("tokenSnap");
            return campaign;
        })));

        assertThat(board(snapshots, new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM),
                imported.sessionId()).maps().getFirst().tokenSnap()).isEqualTo(TokenSnap.GRID);
        assertThat(board(snapshots, new ParticipantPrincipal(older.participantId(), older.sessionId(), Role.GM),
                older.sessionId()).maps().getFirst().tokenSnap()).isNull();
    }

    @Test
    void aMapsLimitsAboveAndBelowTheGroundComeBackWithIt_noneForAMapFromAnArchiveMadeBeforeMapsHadThem()
            throws IOException {
        tokenCommands.setElevationLimits(gm, sessionId, mapId, new MapElevationLimitsCommand(4, 10));
        byte[] archive = export(sessionId);

        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));
        SessionInfo older = importArchive(new ByteArrayInputStream(rewrite(archive, campaign -> {
            ((ObjectNode) campaign.get("maps").get(0)).remove(List.of("highestAbove", "deepestBelow"));
            return campaign;
        })));

        assertThat(board(snapshots, new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM),
                imported.sessionId()).maps().getFirst()).extracting(MapBoardDto::highestAbove,
                MapBoardDto::deepestBelow).containsExactly(4, 10);
        assertThat(board(snapshots, new ParticipantPrincipal(older.participantId(), older.sessionId(), Role.GM),
                older.sessionId()).maps().getFirst()).extracting(MapBoardDto::highestAbove,
                MapBoardDto::deepestBelow).containsExactly(0, 0);
    }

    @Test
    void aMapsHexesComeBackWithIt_squaresForAMapFromAnArchiveMadeBeforeHexes() throws IOException {
        tokenCommands.setGridShape(gm, sessionId, mapId, new MapGridCommand(GridShape.HEX_POINTY, null));
        byte[] archive = export(sessionId);

        SessionInfo imported = importArchive(new ByteArrayInputStream(archive));
        SessionInfo older = importArchive(new ByteArrayInputStream(rewrite(archive, campaign -> {
            ((ObjectNode) campaign.get("maps").get(0)).remove("gridShape");
            return campaign;
        })));

        assertThat(board(snapshots, new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM),
                imported.sessionId()).maps().getFirst().gridShape()).isEqualTo(GridShape.HEX_POINTY);
        assertThat(board(snapshots, new ParticipantPrincipal(older.participantId(), older.sessionId(), Role.GM),
                older.sessionId()).maps().getFirst().gridShape()).isEqualTo(GridShape.SQUARES);
    }

    @Test
    void anArchiveWithALimitBelowTheGroundThatIsNegativeIsRefused() throws IOException {
        byte[] archive = rewrite(export(sessionId), campaign -> {
            ((ObjectNode) campaign.get("maps").get(0)).put("deepestBelow", -3);
            return campaign;
        });

        refused(() -> importArchive(new ByteArrayInputStream(archive)), HttpStatus.BAD_REQUEST,
                "Deepest below the ground must be between 0 and 999 squares");
    }

    @Test
    void anArchiveWithASquareThatIsNoLengthIsRefused() throws IOException {
        byte[] campaignScale = rewrite(export(sessionId), campaign -> {
            campaign.putObject("distances").putObject("square").put("size", 0);
            return campaign;
        });
        refused(() -> importArchive(new ByteArrayInputStream(campaignScale)), HttpStatus.BAD_REQUEST,
                "A square must be longer than 0");
        byte[] mapScale = rewrite(export(sessionId), campaign -> {
            ((ObjectNode) campaign.get("maps").get(0)).putObject("scale").put("unit", "x".repeat(13));
            return campaign;
        });
        refused(() -> importArchive(new ByteArrayInputStream(mapScale)), HttpStatus.BAD_REQUEST,
                "A unit may be at most 12 characters");
    }

    @Test
    void anArchiveWhoseTestsReadWhatItsSheetsLackIsRefused() throws IOException {
        byte[] archive = rewrite(export(sessionId), campaign -> {
            campaign.putObject("tests").put("skillRoll", "d100 + $LUCK");
            return campaign;
        });

        refused(() -> importArchive(new ByteArrayInputStream(archive)), HttpStatus.BAD_REQUEST,
                "Tests: The skill roll: there is no stat, attribute or derived value LUCK");
    }

    private byte[] export(UUID session) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        archives.export(session, out);
        return out.toByteArray();
    }

    private Map<UUID, String> imageNames(ParticipantPrincipal admin, UUID session) {
        Map<UUID, String> names = new LinkedHashMap<>();
        images.list(session).reversed().forEach(image -> names.put(image.id(), image.name()));
        return names;
    }

    /** What is on a map, with ids left out and images named, so a map and its imported copy compare equal. */
    private record MapContent(MapBoardDto map, List<TokenDto> tokens, List<StrokeDto> strokes, List<WallDto> walls,
                              List<NoteDto> notes, List<MapObjectDto> objects, List<FloorDto> floors) {
    }

    private static MapContent withoutIds(MapBoardDto map, Map<UUID, String> imageNames) {
        UUID none = new UUID(0, 0);
        MapBoardDto settings = new MapBoardDto(none, map.name(), map.mapImageId() == null ? null : nameId(
                imageNames.get(map.mapImageId())), map.fogEnabled(), map.autoRecalculateFog(), map.revealed(),
                map.originX(), map.originY(), map.worldWidth(), map.worldHeight(), map.showGrid(), map.gridColor(),
                map.imageScale(), map.imageOffsetX(), map.imageOffsetY(), map.gridOpacity(), map.backgroundColor(),
                map.defaultVisionRadius(), 0, map.turnsEnabled(), map.turn(), map.statesEnabled(), map.stateTurnsGmOnly(),
                map.pcArea(), map.npcArea(), map.objectArea(), map.dark(), map.ambientLight(), map.ambientSight(), map.bakedLighting(),
                map.hatching(), map.hatchingColor(), map.scale(), map.tokenSnap(), map.highestAbove(), map.deepestBelow(),
                map.gridShape(), Boolean.TRUE.equals(map.wallsStopTokens()), map.wallsRouteTokens(), map.exploreAlongWay(),
                map.kind(), map.travel(),
                List.of(), List.of(),
                List.of(), List.of(), List.of(), map.fog(), List.of(), List.of(), null, List.of());
        return new MapContent(settings,
                map.tokens().stream().map(t -> new TokenDto(none, t.type(), t.label(), t.description(), t.x(), t.y(),
                        t.color(), null, t.imageId() == null ? null : nameId(imageNames.get(t.imageId())),
                        t.visionRadius(), t.revealed(), null, t.rotation(), t.acted(),
                        t.states().stream().map(s -> new TokenStateDto(none, s.turnsLeft())).toList(), List.of(), List.of(),
                        t.darkSight(), t.light(), t.size(), List.of(), t.elevation()))
                        .toList(),
                map.strokes().stream().map(s -> new StrokeDto(none, s.color(), s.width(), s.points(),
                        s.playerDrawn(), null)).toList(),
                map.walls().stream().map(w -> new WallDto(none, w.x1(), w.y1(), w.x2(), w.y2(), w.kind(),
                        w.doorOpen(), w.revealed(), w.color(), w.thickness(), w.cap())).toList(),
                map.notes().stream().map(n -> new NoteDto(none, n.title(), n.playerText(), n.gmText(), n.x(), n.y(),
                        n.revealed())).toList(),
                map.objects().stream().map(o -> new MapObjectDto(none, o.name(), o.description(),
                        o.imageId() == null ? null : nameId(imageNames.get(o.imageId())),
                        o.x(), o.y(), o.width(), o.height(), o.rotation(), o.playersCanMove(), o.revealed(),
                        o.blocksVision(), o.round(), o.stackOrder(), o.color(), o.visionLimit(), o.opacity(),
                        o.overheadImageId() == null ? null : nameId(imageNames.get(o.overheadImageId())),
                        Boolean.TRUE.equals(o.locked()), o.light())).toList(),
                map.floors().stream().map(f -> new FloorDto(none, f.name(), f.points(),
                        nameId(imageNames.get(f.imageId())), f.tileSquares(), f.rotation(), f.offsetX(), f.offsetY(),
                        f.softEdge(), f.opacity(), f.stackOrder())).toList());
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

    /** Imports the archive as the admin page does, with a game master called Morgan. */
    private SessionInfo importArchive(java.io.InputStream in) {
        return archives.importArchive(in, "Morgan", null);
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
