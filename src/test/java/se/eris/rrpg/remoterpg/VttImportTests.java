package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockMultipartFile;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.ImageDto;
import se.eris.rrpg.remoterpg.dto.MakeStairsCommand;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.StairsCommands;
import se.eris.rrpg.remoterpg.service.UndoService;
import se.eris.rrpg.remoterpg.service.FloorCommands;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.FloorDto;
import se.eris.rrpg.remoterpg.dto.FloorCommand;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.RemoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.VttImported;
import se.eris.rrpg.remoterpg.repository.WallRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.LimitSettings;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.ObjectCommands;
import se.eris.rrpg.remoterpg.service.ObjectImportService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.VttImportService;
import se.eris.rrpg.remoterpg.service.VttImportService.Options;
import se.eris.rrpg.remoterpg.service.WallCommands;
import se.eris.rrpg.remoterpg.web.MapFileController;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/** Importing a Universal VTT file (dd2vtt) onto a map: its picture, size, walls, doors, windows, obstacles and lights. */
@ApplicationTest
class VttImportTests {

    private static final Options ALL = new Options(true, false, null);

    @Autowired
    StairsCommands stairs;
    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    VttImportService imports;
    @Autowired
    ObjectImportService objectImports;
    @Autowired
    ObjectCommands objectCommands;
    @Autowired
    MapService maps;
    @Autowired
    ImageService images;
    @Autowired
    WallCommands wallCommands;
    @Autowired
    LimitSettings limitSettings;
    @Autowired
    TokenCommands tokens;
    @Autowired
    FogService fog;
    @Autowired
    WallRepository walls;
    @Autowired
    FloorCommands floorCommands;
    @Autowired
    UndoService undo;
    @Autowired
    PlayerFilter filter;
    @Autowired
    MapFileController controller;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Dungeon", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        mapId = campaign.mapId();
        player = campaign.player();
    }

    private MapBoardDto map() {
        return board(snapshots, gm, sessionId).maps().getFirst();
    }

    private List<Wall> mapWalls() {
        return walls.findByMapIdOrderByCreatedAt(mapId);
    }

    private static byte[] picture() {
        return TestImages.pngOfSize(1000, 600);
    }

    private static String base64(byte[] data) {
        return Base64.getEncoder().encodeToString(data);
    }

    /** A map 10 by 6 squares of 100 pixels, with the members {@code more} (each preceded by a comma). */
    private static byte[] vtt(String more) {
        return vtt(10, 6, 100, picture(), more);
    }

    private static byte[] vtt(double columns, double rows, int pixels, byte[] picture, String more) {
        return """
                {"format":0.3,"resolution":{"map_origin":{"x":0,"y":0},"map_size":{"x":%s,"y":%s},"pixels_per_grid":%d}%s,
                 "environment":{"baked_lighting":true},"image":"%s"}"""
                .formatted(columns, rows, pixels, more, base64(picture)).getBytes(StandardCharsets.UTF_8);
    }

    /** Walls round a room 3 by 2 squares with a doorway, a closed door in it, a window beside, and a pillar. */
    private static final String ROOM = """
            ,"line_of_sight":[[{"x":1,"y":1},{"x":4,"y":1},{"x":4,"y":3}],[{"x":1,"y":3},{"x":1,"y":1}]],
            "objects_line_of_sight":[[{"x":2,"y":2},{"x":2.5,"y":2},{"x":2.5,"y":2.5},{"x":2,"y":2}]],
            "portals":[{"position":{"x":1.5,"y":3},"bounds":[{"x":1,"y":3},{"x":2,"y":3}],"closed":true},
                       {"bounds":[{"x":2,"y":3},{"x":3,"y":3}],"closed":false,"freestanding":true}],
            "lights":[{"position":{"x":2,"y":2},"range":4}]""";

    private VttImportService.Result importMap(byte[] file, Options options) {
        return imports.importMap(gm, sessionId, mapId, "room.dd2vtt", new ByteArrayInputStream(file), options);
    }

    private static byte[] zip(Object... namesAndData) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(bytes)) {
            for (int i = 0; i < namesAndData.length; i += 2) {
                zip.putNextEntry(new ZipEntry((String) namesAndData[i]));
                zip.write((byte[]) namesAndData[i + 1]);
                zip.closeEntry();
            }
        }
        return bytes.toByteArray();
    }

    private void refused(byte[] file, String message) {
        UUID picture = map().mapImageId();
        Refusals.refused(() -> importMap(file, ALL), HttpStatus.BAD_REQUEST, message);
        assertThat(map().mapImageId()).isEqualTo(picture);
    }

    @Test
    void thePictureIsScaledForItsSquaresToBeTheBoards() {
        importMap(vtt(ROOM), ALL);

        assertThat(map().imageScale()).isEqualTo(0.7);
        assertThat(map().worldWidth()).isEqualTo(700);
        assertThat(map().worldHeight()).isEqualTo(420);
    }

    @Test
    void thePicturesOwnWidthCounts_ratherThanWhatTheFileSays() {
        importMap(vtt(10, 6, 200, picture(), ""), ALL);

        assertThat(map().imageScale()).isEqualTo(0.7);
    }

    @Test
    void aPictureWhoseSizeCannotBeReadIsScaledAsTheFileSays() {
        importMap(vtt(10, 6, 140, TestImages.unmeasured(), ""), ALL);

        assertThat(map().imageScale()).isEqualTo(0.5);
    }

    @Test
    void ofAJpegOnlyItsFirstPictureIsStored() {
        importMap(vtt(10, 6, 140, TestImages.jpegWithASecond(), ""), ALL);

        assertThat(images.list(sessionId)).extracting(ImageDto::size).containsExactly((long) TestImages.jpeg().length);
    }

    @Test
    void aPartOfASquareAtTheEdgeIsAWholeOne() {
        importMap(vtt(10, 5.5, 100, picture(), ""), ALL);

        assertThat(map().worldHeight()).isEqualTo(420);
    }

    @Test
    void theWallsDoorsWindowsAndObstaclesAreWhereTheFileHasThem() {
        VttImported imported = importMap(vtt(ROOM), new Options(true, false, "#AABBCC")).imported();

        assertThat(imported).isEqualTo(new VttImported(3, 1, 1, 1, 1, 0));
        assertThat(mapWalls()).extracting(Wall::getColor).containsOnly("#aabbcc");
        assertThat(mapWalls()).filteredOn(wall -> wall.getKind() == WallKind.DOOR)
                .extracting(Wall::getX1, Wall::getY1, Wall::getX2, Wall::getY2, Wall::isDoorOpen)
                .containsExactly(tuple(70.0, 210.0, 140.0, 210.0, false));
        assertThat(mapWalls()).filteredOn(wall -> wall.getKind() == WallKind.WINDOW)
                .extracting(Wall::getX1, Wall::getY1, Wall::getX2, Wall::getY2, Wall::isDoorOpen)
                .containsExactly(tuple(140.0, 210.0, 210.0, 210.0, true));
        assertThat(mapWalls()).filteredOn(wall -> wall.getKind() == WallKind.WALL)
                .extracting(Wall::getX1, Wall::getY1, Wall::getX2, Wall::getY2)
                .contains(tuple(70.0, 70.0, 280.0, 70.0),
                        tuple(140.0, 140.0, 175.0, 140.0));
    }

    @Test
    void obstaclesCanBeLeftOut() {
        assertThat(importMap(vtt(ROOM), new Options(false, false, null)).imported())
                .isEqualTo(new VttImported(3, 0, 1, 1, 1, 0));
        assertThat(mapWalls()).hasSize(5);
    }

    @Test
    void aFileWithOnlyAPictureIsFine_andPortalsThatAreNoDoorsAreLeftOut() {
        assertThat(importMap(vtt(""), ALL).imported()).isEqualTo(new VttImported(0, 0, 0, 0, 0, 0));
        assertThat(importMap(vtt("""
                ,"portals":[null,{},{"bounds":[{"x":1,"y":1}]},{"bounds":[{"x":1,"y":1},{"x":1,"y":1}]}]"""), ALL)
                .imported().doors()).isZero();
    }

    /** The map with these lights, where little but {@code ambient} lights it. */
    private static byte[] lit(String ambient, String lights) {
        return new String(vtt(",\"lights\":[" + lights + "]"), StandardCharsets.UTF_8)
                .replace("\"baked_lighting\":true", "\"baked_lighting\":false,\"ambient_light\":\"" + ambient + "\"")
                .getBytes(StandardCharsets.UTF_8);
    }

    private static final String TORCH =
            "{\"position\":{\"x\":2,\"y\":3},\"range\":4,\"intensity\":0.5,\"color\":\"ffFFB86B\",\"shadows\":false}";

    /** A table turned none, a round pillar (an octagon), a triangle of rock and a low fence, each an obstacle. */
    private static final String OBSTACLES = """
            ,"objects_line_of_sight":[
            [{"x":1,"y":1},{"x":3,"y":1},{"x":3,"y":2},{"x":1,"y":2},{"x":1,"y":1}],
            [{"x":5.5,"y":1},{"x":5.354,"y":1.354},{"x":5,"y":1.5},{"x":4.646,"y":1.354},{"x":4.5,"y":1},
             {"x":4.646,"y":0.646},{"x":5,"y":0.5},{"x":5.354,"y":0.646},{"x":5.5,"y":1}],
            [{"x":7,"y":1},{"x":8,"y":1},{"x":8,"y":2},{"x":7,"y":1}],
            [{"x":1,"y":5},{"x":4,"y":5}]]""";

    @Nested
    class Obstacles {

        @Test
        void areHiddenLockedObjectsThatShowNothing_blockingTheViewAsTheyAreShaped() {
            VttImported imported = importMap(vtt(OBSTACLES), ALL).imported();

            assertThat(imported).isEqualTo(new VttImported(0, 4, 0, 0, 0, 0));
            assertThat(map().objects()).hasSize(4).allSatisfy(object -> {
                assertThat(object.name()).isEqualTo("Obstacle");
                assertThat(object.color()).isEqualTo("#ffffff00");
                assertThat(object.revealed()).isFalse();
                assertThat(object.locked()).isTrue();
            });
            assertThat(map().objects()).extracting(MapObjectDto::x, MapObjectDto::y, MapObjectDto::width,
                    MapObjectDto::height, MapObjectDto::round, MapObjectDto::blocksVision).containsExactly(
                    tuple(140.0, 105.0, 2.0, 1.0, false, true), tuple(350.0, 70.0, 1.0, 1.0, true, true),
                    tuple(525.0, 105.0, 1.0, 1.0, false, false), tuple(175.0, 350.0, 3.0, 0.1, false, false));
        }

        @Test
        void ofOtherShapesHaveTheirOutlinesAsWallsOfTheirOwn_thatMoveWithThem() {
            importMap(vtt(OBSTACLES), ALL);

            UUID rock = map().objects().get(2).id();
            assertThat(mapWalls()).hasSize(4);
            assertThat(walls.findByObjectIdOrderByCreatedAt(rock)).hasSize(3);
            assertThat(walls.findByObjectIdOrderByCreatedAt(map().objects().get(3).id())).hasSize(1);
            objectCommands.removeObject(gm, sessionId, mapId, new RemoveObjectCommand(rock, null));
            assertThat(mapWalls()).hasSize(1);
        }

        @Test
        void areLeftOutWhenNotAskedFor() {
            assertThat(importMap(vtt(OBSTACLES), new Options(false, false, null)).imported().obstacles()).isZero();
            assertThat(map().objects()).isEmpty();
            assertThat(mapWalls()).isEmpty();
        }

        @Test
        void takeThePlaceOfThoseImportedBefore_wallsAndAll_unlessTheyAreKept() {
            objectImports.importObjects(gm, sessionId, mapId, "Rock.zip", new ByteArrayInputStream(ObjectsArchives.of(
                    "[{\"name\":\"Rock\",\"width\":1,\"height\":1,\"blocksVision\":true}]")), 350, 350, false);
            importMap(vtt(OBSTACLES), ALL);

            List<BoardEvent> events = importMap(vtt(OBSTACLES), ALL).events();
            assertThat(map().objects()).extracting(MapObjectDto::name)
                    .containsExactly("Rock", "Obstacle", "Obstacle", "Obstacle", "Obstacle");
            assertThat(mapWalls()).hasSize(4);
            assertThat(events).extracting(BoardEvent::type)
                    .filteredOn(type -> type == EventType.OBJECT_REMOVED).hasSize(4);
            assertThat(events).extracting(BoardEvent::type)
                    .filteredOn(type -> type == EventType.WALL_REMOVED).hasSize(4);

            importMap(vtt(OBSTACLES), new Options(true, true, null));
            assertThat(map().objects()).hasSize(1 + 8);
            assertThat(mapWalls()).hasSize(8);
        }

        @Test
        void areWalls_whereTheMapHoldsNoMoreObjects_theLightsFirst() {
            StringBuilder crates = new StringBuilder();
            for (int i = 0; i < 503; i++) {
                crates.append(i == 0 ? "" : ",").append("""
                        [{"x":%1$d,"y":%2$d},{"x":%1$d.5,"y":%2$d},{"x":%1$d.5,"y":%2$d.5},{"x":%1$d,"y":%2$d.5},{"x":%1$d,"y":%2$d}]"""
                        .formatted(i % 50, i / 50));
            }
            VttImported imported = importMap(vtt(50, 50, 20, picture(),
                    ",\"lights\":[" + TORCH + "],\"objects_line_of_sight\":[" + crates + "]"), ALL).imported();

            assertThat(imported).isEqualTo(new VttImported(4 * 4, 499, 0, 0, 1, 0));
            assertThat(map().objects()).hasSize(500);
            assertThat(mapWalls()).hasSize(16).allSatisfy(wall -> assertThat(wall.getObjectId()).isNull());
        }

        /** With fog of war, and nothing of the map explored; then without. */
        @Test
        void thePlayersHearOfWhatAnImportTakesAwayOnlyWhereTheySawIt() {
            maps.setRevealed(gm, sessionId, mapId, new RevealMapCommand(true));
            Options clearing = new Options(true, false, null, true, false, false, null);
            for (boolean fogged : new boolean[]{true, false}) {
                wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(70, 70, 140, 70, WallKind.WALL));
                maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(fogged, false));

                assertThat(importMap(vtt(""), clearing).events())
                        .filteredOn(event -> event.type() == EventType.WALL_REMOVED).isNotEmpty()
                        .allSatisfy(event -> assertThat(filter.forPlayers(event) == null).isEqualTo(fogged));
            }
        }

        /** A table between the PC and one NPC, and an NPC beside the table. */
        @Test
        void blockTheViewFromTheStart() {
            maps.setRevealed(gm, sessionId, mapId, new RevealMapCommand(true));
            UUID pc = tokens.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.PC, "Alice", null, 35, 105,
                    "#ff0000", player.participantId(), null)).token().id();
            tokens.setVision(gm, sessionId, mapId, Dtos.setVision(pc, 6));
            UUID behind = npc("Dragon", 245, 105);
            UUID beside = npc("Rat", 70, 35);
            maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, true));
            assertThat(seenByPlayer()).contains(pc, behind, beside);

            importMap(vtt(OBSTACLES), ALL);

            assertThat(seenByPlayer()).contains(pc, beside).doesNotContain(behind);
            assertThat(board(snapshots, player, sessionId).maps().getFirst().objects()).isEmpty();
        }
    }

    @Nested
    class Lights {

        /** In place of the lights an import before put there, which make room for them. */
        @Test
        void areAsManyAsTheMapMayHave_theRestIsLeftOut() {
            String twelve = String.join(",", Collections.nCopies(12, TORCH));
            importMap(lit("ff141414", twelve), ALL);
            limitSettings.change(Map.of("lightsPerMap", 10L), null);
            try {
                VttImported imported = importMap(lit("ff141414", twelve), ALL).imported();

                assertThat(imported.lights()).isEqualTo(10);
                assertThat(imported.lightsLeftOut()).isEqualTo(2);
                assertThat(map().objects()).hasSize(10);
            } finally {
                limitSettings.change(Map.of("lightsPerMap", 500L), null);
            }
        }

        @Test
        void areHiddenLockedObjectsThatShowNothingButTheirLight() {
            List<BoardEvent> events = importMap(lit("ff141414", TORCH), ALL).events();

            assertThat(map().objects()).singleElement().satisfies(object -> {
                assertThat(object.x()).isEqualTo(140);
                assertThat(object.y()).isEqualTo(210);
                assertThat(object.light()).isEqualTo(new Light(4, "#ffb86b", 0.5, false, true));
                assertThat(object.color()).isEqualTo("#ffffff00");
                assertThat(object.revealed()).isFalse();
                assertThat(object.locked()).isTrue();
            });
            assertThat(events).extracting(BoardEvent::type).contains(EventType.OBJECT_ADDED);
            assertThat(map().dark()).isTrue();
            assertThat(map().ambientLight()).isEqualTo("#141414");
            assertThat(map().bakedLighting()).isFalse();
            assertThat(map().glows()).hasSize(1);
        }

        @Test
        void makeNoMapDarkThatIsLightAllTheSame_orHasNoLights_orDoesNotSay() {
            importMap(lit("ffffffff", TORCH), ALL);
            assertThat(map().dark()).isFalse();
            assertThat(map().objects()).hasSize(1);
            importMap(lit("ff000000", ""), ALL);
            assertThat(map().dark()).isFalse();
            importMap(vtt(",\"lights\":[" + TORCH + "]"), ALL);
            assertThat(map().dark()).isFalse();
            assertThat(map().bakedLighting()).isTrue();
        }

        @Test
        void oddOnesAreBroughtWithinTheLimits_andThoseWithoutAPlaceOnTheMapLeftOut() {
            VttImported imported = importMap(lit("ff000000", """
                    {"position":{"x":1,"y":1},"range":99,"intensity":7,"color":"odd"},
                    {"position":{"x":1,"y":1},"range":0.01},
                    {"position":{"x":11,"y":1},"range":3}, {"position":{"x":1},"range":3}, {"range":3}, null,
                    {"position":{"x":1,"y":1}}, {"position":{"x":1,"y":1},"range":0}"""), ALL).imported();

            assertThat(imported).isEqualTo(new VttImported(0, 0, 0, 0, 2, 6));
            assertThat(map().objects()).extracting(MapObjectDto::light).containsExactly(
                    new Light(30, "#ffffff", 1, true, true), new Light(0.5, "#ffffff", 1, true, true));
        }

        @Test
        void takeThePlaceOfThoseThatAreNothingElse_unlessTheyAreKept() {
            objectImports.importObjects(gm, sessionId, mapId, "Fire.zip", new ByteArrayInputStream(ObjectsArchives.of(
                    "[{\"name\":\"Fire\",\"width\":1,\"height\":1,\"light\":{\"range\":4,\"color\":\"#ffeeaa\","
                            + "\"intensity\":0.5,\"shadows\":true,\"lit\":true}}]")), 350, 350, false);
            importMap(lit("ff000000", TORCH), ALL);

            importMap(lit("ff000000", TORCH), ALL);
            assertThat(map().objects()).extracting(MapObjectDto::name).containsExactlyInAnyOrder("Fire", "Light");
            importMap(lit("ff000000", TORCH), new Options(true, false, null, true, true));
            assertThat(map().objects()).hasSize(3);
        }

        @Test
        void stayWhenTheGmMadeThemStairs() {
            importMap(lit("ff000000", TORCH), ALL);
            UUID light = map().objects().getFirst().id();
            stairs.make(gm, sessionId, mapId, new MakeStairsCommand(new MakeStairsCommand.End(light, null, null),
                    new MakeStairsCommand.End(UUID.randomUUID(), 100.0, 100.0), "A", null));

            importMap(lit("ff000000", TORCH), ALL);

            assertThat(map().objects()).hasSize(3).extracting(MapObjectDto::id).contains(light);
        }

        @Test
        void areLeftOutWhenNotAskedFor_andTheMapsLightStays() {
            maps.setLight(gm, sessionId, mapId, Dtos.lightSettings(true, "#010203", false));

            VttImported imported = importMap(lit("ffffffff", TORCH), new Options(true, false, null, false, false))
                    .imported();

            assertThat(imported.lights()).isZero();
            assertThat(imported.lightsLeftOut()).isZero();
            assertThat(map().objects()).isEmpty();
            assertThat(map().dark()).isTrue();
            assertThat(map().ambientLight()).isEqualTo("#010203");
        }

        @Test
        void areAsManyAsTheMapHolds() {
            String many = String.join(",", Collections.nCopies(503, TORCH));

            assertThat(importMap(lit("ff000000", many), ALL).imported())
                    .isEqualTo(new VttImported(0, 0, 0, 0, 500, 3));
        }
    }

    @Nested
    class WallsOnTheMap {

        UUID wallId;

        @BeforeEach
        void wallAndHouse() {
            wallId = wallCommands.addWall(gm, sessionId, mapId,
                    Dtos.addWall(0, 0, 700, 0, WallKind.WALL, null)).getFirst().wall().id();
            objectImports.importObjects(gm, sessionId, mapId, "House.zip", new ByteArrayInputStream(ObjectsArchives.of(
                    "[{\"name\":\"House\",\"width\":4,\"height\":3,\"walls\":"
                            + "[{\"x1\":-2,\"y1\":-1.5,\"x2\":2,\"y2\":-1.5,\"kind\":\"WALL\"}]}]")), 350, 350, false);
        }

        @Test
        void areReplaced_butForThoseOfObjects() {
            List<BoardEvent> events = importMap(vtt(ROOM), ALL).events();

            assertThat(mapWalls()).hasSize(1 + 8).extracting(Wall::getId).doesNotContain(wallId);
            assertThat(map().objects()).extracting(MapObjectDto::name).contains("House");
            assertThat(events).extracting(BoardEvent::type).startsWith(EventType.WALL_REMOVED, EventType.MAP_UPDATED)
                    .filteredOn(type -> type == EventType.WALL_ADDED).hasSize(8);
        }

        @Test
        void stayWhenKept() {
            importMap(vtt(ROOM), new Options(true, true, null));

            assertThat(mapWalls()).hasSize(2 + 8).extracting(Wall::getId).contains(wallId);
        }

        @Test
        void areAsTheyWere_afterAFileThatCannotBeUsed() {
            refused("{}".getBytes(StandardCharsets.UTF_8), "does not say how large");

            assertThat(mapWalls()).hasSize(2);
        }
    }

    @Test
    void moreWallsThanAMapHoldsAreRefused_sayingThatLeavingOutObstaclesMayHelp() {
        StringBuilder pillars = new StringBuilder();
        for (int i = 0; i < 2_001; i++) {
            pillars.append(i == 0 ? "" : ",").append("[{\"x\":%d,\"y\":%d},{\"x\":%d,\"y\":%d.5}]"
                    .formatted(i % 50, i / 50, i % 50, i / 50));
        }
        byte[] file = vtt(50, 50, 20, picture(), ",\"objects_line_of_sight\":[" + pillars + "]");

        refused(file, "Importing it without its obstacles");
        assertThat(importMap(file, new Options(false, false, null)).imported().obstacles()).isZero();
    }

    /**
     * A PC in a closed room 2 squares wide, and an NPC outside it, on a fogged map the players see. Without automatic
     * recalculation the players see nothing new until the GM recalculates.
     */
    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void theFogIsWorkedOutWithTheNewWalls_soNothingBehindThemIsSeen(boolean automatic) {
        maps.setRevealed(gm, sessionId, mapId, new RevealMapCommand(true));
        UUID pc = tokens.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.PC, "Alice", null, 140, 140,
                "#ff0000", player.participantId(), null)).token().id();
        tokens.setVision(gm, sessionId, mapId, Dtos.setVision(pc, 6));
        UUID inside = npc("Rat", 175, 140);
        UUID outside = npc("Dragon", 350, 140);
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, automatic));
        assertThat(seenByPlayer()).contains(pc, inside, outside);

        importMap(vtt("""
                ,"line_of_sight":[[{"x":1,"y":1},{"x":3,"y":1},{"x":3,"y":3},{"x":1,"y":3},{"x":1,"y":1}]]"""), ALL);

        if (!automatic) {
            assertThat(seenByPlayer()).contains(pc).doesNotContain(inside, outside);
            wallCommands.recalculateFog(gm, sessionId, mapId);
        }
        assertThat(seenByPlayer()).contains(pc, inside).doesNotContain(outside);
    }

    private UUID npc(String name, double x, double y) {
        UUID id = tokens.addToken(gm, sessionId, mapId,
                Dtos.addToken(TokenType.NPC, name, null, x, y, "#00ff00", null, null)).token().id();
        tokens.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(id, true));
        return id;
    }

    private List<UUID> seenByPlayer() {
        AwaitFog.done(fog);
        return board(snapshots, player, sessionId).maps().getFirst().tokens().stream().map(TokenDto::id).toList();
    }

    /** As maps are sold: the file in an archive with its pictures and a text. */
    @Test
    void aMapPackBecomesTheMap() throws IOException {
        VttImportService.Result result = imports.importMap(gm, sessionId, mapId, "room-night.zip",
                new ByteArrayInputStream(zip("room-night_grid.png", picture(), "room-night_gridless.png", picture(),
                        "room-night.dd2vtt", vtt(ROOM), "README.txt", "hi".getBytes(StandardCharsets.UTF_8))), ALL);

        assertThat(result.imported()).isEqualTo(new VttImported(3, 1, 1, 1, 1, 0));
        assertThat(mapWalls()).hasSize(8);
        assertThat(images.listByType(gm, sessionId, ImageType.BACKGROUND)).singleElement()
                .satisfies(image -> assertThat(image.name()).isEqualTo("room-night"));
        assertThat(images.bytes(gm, sessionId, map().mapImageId())).isEqualTo(picture());
    }

    @Test
    void anArchiveMayHoldOneMap_besidesOtherFilesAndWhatMacOsAdds() throws IOException {
        importMap(zip("readme.txt", "hi".getBytes(StandardCharsets.UTF_8), "maps/Cave.UVTT", vtt(ROOM),
                "__MACOSX/maps/._Cave.uvtt", new byte[]{1}), ALL);

        assertThat(images.listByType(gm, sessionId, ImageType.BACKGROUND)).extracting("name").containsExactly("Cave");
        refused(zip("a.dd2vtt", vtt(""), "b.df2vtt", vtt("")), "several maps");
        refused(zip("a.png", picture()), "holds no .dd2vtt");
    }

    @Test
    void aPictureLargerThanJacksonTakesAsAStringIsRead() {
        byte[] large = TestImages.pngWithData(1000, 600, new byte[18 * 1024 * 1024]);

        importMap(vtt(10, 6, 100, large, ""), ALL);

        assertThat(images.bytes(gm, sessionId, map().mapImageId())).hasSize(large.length);
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', textBlock = """
            not json | is not a Universal VTT
            [] | is not a Universal VTT
            null | does not say how large
            {"resolution":{"map_size":{"x":3}}} | does not say how large
            {"resolution":{"map_size":{"x":3,"y":3}}} | holds no picture
            {"resolution":{"map_size":{"x":3,"y":3}},"image":"AAAA"} | not a PNG
            {"resolution":{"map_size":{"x":0,"y":3}},"image":"AAAA"} | 1 to 200 squares
            {"resolution":{"map_size":{"x":3,"y":201}},"image":"AAAA"} | 1 to 200 squares
            """)
    void aFileThatCannotBeUsedIsRefused_sayingWhy(String file, String why) {
        refused(file.getBytes(StandardCharsets.UTF_8), why);
    }

    @Test
    void pointsWithoutAPlace_andPicturesTooCoarseOrTooLarge_areRefused() {
        refused(vtt(",\"line_of_sight\":[[{\"x\":1},{\"x\":2,\"y\":2}]]"), "without a place");
        refused(vtt(",\"line_of_sight\":[[{\"x\":1e9,\"y\":1},{\"x\":2,\"y\":2}]]"), "out of range");
        refused(vtt(200, 6, 5, picture(), ""), "pixels per square");
        refused(vtt(10, 6, 100, TestImages.pngOfSize(20_000, 600), ""), "at most 16384");
    }

    @Test
    void holdsAFileToWhatIsTakenNow_butOneWithoutWallsComesOnAMapWithMore() {
        for (int i = 0; i < 101; i++) {
            wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(10 * i, 10, 10 * i, 60, WallKind.WALL));
        }
        Options keepingWalls = new Options(false, true, null, false, true, true, null);
        limitSettings.change(Map.of("wallsPerMap", 100L, "mapSquares", 50L), null);
        try {
            refused(vtt(51, 6, 100, picture(), ""), "not 1 to 50 squares");
            Refusals.refused(() -> importMap(vtt(ROOM), keepingWalls), HttpStatus.BAD_REQUEST, "at most 100");
            assertThatCode(() -> importMap(vtt(""), keepingWalls)).doesNotThrowAnyException();
        } finally {
            limitSettings.change(Map.of("wallsPerMap", 2_000L, "mapSquares", 200L), null);
        }
    }

    @Test
    void onlyTheGmImports_onAMapOfTheCampaign_inAColorThatIsOne() {
        Refusals.refused(() -> imports.importMap(player, sessionId, mapId, "a.dd2vtt",
                new ByteArrayInputStream(vtt("")), ALL), HttpStatus.FORBIDDEN, "Only the game master");
        assertThatThrownBy(() -> imports.importMap(gm, sessionId, UUID.randomUUID(), "a.dd2vtt",
                new ByteArrayInputStream(vtt("")), ALL)).hasMessageContaining("Map not found");
        assertThatThrownBy(() -> importMap(vtt(""), new Options(true, false, "red")))
                .hasMessageContaining("Wall color");
    }

    @Test
    void theUploadAnswersWhatWasImported() throws IOException {
        MockMultipartFile file = new MockMultipartFile("file", "room.dd2vtt", "application/json", vtt(ROOM));

        assertThat(controller.importVtt(sessionId, mapId, file, true, false, "#123456", true, false, true, null, gm))
                .isEqualTo(new VttImported(3, 1, 1, 1, 1, 0));
        assertThat(mapWalls()).hasSize(8);
    }

    /** Floors would cover the picture; putting them back brings neither the old picture nor the walls. */
    @Test
    void theMapsFloorsGoWhenAskedTo_andCanBePutBack() {
        UUID texture = images.store(gm, sessionId, TestImages.png("Planks.png"), ImageType.FLOOR);
        for (int i = 0; i < 2; i++) {
            floorCommands.addFloor(gm, sessionId, mapId, new FloorCommand(null, "Planks",
                    List.of(0.0, 0.0, 70.0, 0.0, 70.0, 70.0), texture, 16, 0, 0, 0, 0, 1));
        }
        List<FloorDto> before = map().floors();

        importMap(vtt(ROOM), ALL);
        assertThat(map().floors()).isEqualTo(before);

        UUID undoId = UUID.randomUUID();
        VttImportService.Result result = importMap(vtt(ROOM), new Options(true, false, null, true, false, false, undoId));
        assertThat(result.events()).filteredOn(e -> e.type() == EventType.FLOOR_REMOVED).extracting(BoardEvent::floorId)
                .containsExactlyElementsOf(before.stream().map(FloorDto::id).toList());
        assertThat(map().floors()).isEmpty();
        UUID picture = map().mapImageId();

        undo.restore(gm, sessionId, new RestoreCommand(undoId));
        assertThat(map().floors()).isEqualTo(before);
        assertThat(map().mapImageId()).isEqualTo(picture);

        importMap(vtt(ROOM), new Options(true, false, null, true, false, false, null));
        assertThat(map().floors()).as("without an undo id they are not kept").isEmpty();
        UUID none = UUID.randomUUID();
        importMap(vtt(ROOM), new Options(true, false, null, true, false, false, none));
        assertThatThrownBy(() -> undo.restore(gm, sessionId, new RestoreCommand(none))).as("nothing was removed")
                .hasMessageContaining("Too late");
    }

    /** Importing a file as a new map, from the + after the map tabs or the getting-started card. */
    @Nested
    class AsANewMap {

        private VttImportService.NewMap importNew(String filename, byte[] file) {
            return imports.importNewMap(gm, sessionId, filename, new ByteArrayInputStream(file), ALL);
        }

        private List<MapBoardDto> allMaps() {
            return board(snapshots, gm, sessionId).maps();
        }

        @Test
        void isAMapOfItsOwn_hiddenFromThePlayers_namedAfterTheFile_andTheOthersStayAsTheyWere() {
            MapBoardDto before = map();

            VttImportService.NewMap made = importNew("Crypt of Ash.dd2vtt", vtt(ROOM));

            assertThat(allMaps()).hasSize(2);
            assertThat(allMaps().getFirst()).isEqualTo(before);
            MapBoardDto added = allMaps().get(1);
            assertThat(added.id()).isEqualTo(made.mapId());
            assertThat(added.name()).isEqualTo("Crypt of Ash");
            assertThat(added.revealed()).isFalse();
            assertThat(added.mapImageId()).isNotNull();
            assertThat(walls.findByMapIdOrderByCreatedAt(made.mapId())).hasSize(8);
            assertThat(mapWalls()).isEmpty();
            assertThat(made.result().imported()).isEqualTo(new VttImported(3, 1, 1, 1, 1, 0));
            assertThat(made.result().events().getFirst().type()).isEqualTo(EventType.MAP_ADDED);
            assertThat(made.result().events()).allMatch(e -> made.mapId().equals(e.mapId()));
        }

        @Test
        void leavesNoMapBehind_whenTheFileCannotBeUsed() {
            Refusals.refused(() -> importNew("broken.dd2vtt", "not json".getBytes(StandardCharsets.UTF_8)),
                    HttpStatus.BAD_REQUEST, "is not a Universal VTT");

            assertThat(allMaps()).hasSize(1);
        }

        @Test
        void isRefused_whenTheCampaignHasAllTheMapsItCanHave() {
            while (allMaps().size() < 20) {
                maps.addMap(gm, sessionId, new AddMapCommand(null));
            }

            Refusals.refused(() -> importNew("room.dd2vtt", vtt(ROOM)), HttpStatus.BAD_REQUEST,
                    "20 maps, the most");
            assertThat(allMaps()).hasSize(20);
        }

        @Test
        void isTheGmsAlone() {
            Refusals.refused(() -> imports.importNewMap(player, sessionId, "room.dd2vtt",
                    new ByteArrayInputStream(vtt(ROOM)), ALL), HttpStatus.FORBIDDEN, "Only the game master");
            assertThat(allMaps()).hasSize(1);
        }

        @ParameterizedTest
        @CsvSource(delimiter = '|', nullValues = "NULL", textBlock = """
                maps/Cave.dd2vtt | Cave
                C:\\maps\\Cave.uvtt | Cave
                '  Cave  .zip' | Cave
                NULL | Map 2
                """)
        void takesTheFilesNameWithoutItsFolderOrExtension_orTheNextNumberWithoutOne(String filename, String name) {
            importNew(filename, vtt(""));

            assertThat(allMaps().get(1).name()).isEqualTo(name);
        }

        @Test
        void cutsALongNameToWhatAMapsNameHolds_neverInTheMiddleOfACharacter() {
            importNew("a".repeat(48) + "\uD83D\uDE00more.dd2vtt", vtt(""));
            importNew("a".repeat(49) + "\uD83D\uDE00more.dd2vtt", vtt(""));

            assertThat(allMaps().get(1).name()).isEqualTo("a".repeat(48) + "\uD83D\uDE00");
            assertThat(allMaps().get(2).name()).isEqualTo("a".repeat(49));
        }

        @Test
        void theUploadAnswersTheNewMapAndWhatWasImported() throws IOException {
            MockMultipartFile file = new MockMultipartFile("file", "room.dd2vtt", "application/json", vtt(ROOM));

            MapFileController.NewVttMap answer = controller.importVttAsNewMap(sessionId, file, true, "#123456", true,
                    gm);

            assertThat(answer.mapId()).isEqualTo(allMaps().get(1).id());
            assertThat(answer.imported()).isEqualTo(new VttImported(3, 1, 1, 1, 1, 0));
            assertThat(walls.findByMapIdOrderByCreatedAt(answer.mapId())).extracting(Wall::getColor)
                    .contains("#123456");
        }
    }
}
