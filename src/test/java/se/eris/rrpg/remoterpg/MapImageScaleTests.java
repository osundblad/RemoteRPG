package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockMultipartFile;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.AddObjectCommand;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.FloorCommand;
import se.eris.rrpg.remoterpg.dto.FloorDto;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.ImageOffsetCommand;
import se.eris.rrpg.remoterpg.dto.ImageScaleCommand;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.ResizeMapCommand;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.dto.WallIdCommand;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.ObjectCommands;
import se.eris.rrpg.remoterpg.service.BoardSettings;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.DrawingCommands;
import se.eris.rrpg.remoterpg.service.FloorCommands;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.UndoService;
import se.eris.rrpg.remoterpg.service.WallCommands;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * The picture of a map can be scaled relative to the grid, so it can be lined up with it; the GM can undo a new picture
 * or its removal.
 */
@ApplicationTest
class MapImageScaleTests {

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    MapService maps;
    @Autowired
    ImageService images;
    @Autowired
    PlayerFilter filter;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID town;
    UUID dungeon;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Campaign", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        town = campaign.mapId();
        player = campaign.player();
        dungeon = maps.addMap(gm, sessionId, new AddMapCommand("Dungeon")).map().id();
    }

    private MapBoardDto map(ParticipantPrincipal who, UUID mapId) {
        return board(snapshots, who, sessionId).maps().stream().filter(m -> m.id().equals(mapId)).findFirst()
                .orElseThrow();
    }

    @Test
    void thePictureIsAtItsNaturalSizeByDefault() {
        assertThat(map(gm, town).imageScale()).isEqualTo(1.0);
    }

    @Test
    void theGmScalesThePictureOfOneMapAndPlayersSeeIt() {
        BoardEvent event = maps.setImageScale(gm, sessionId, town, new ImageScaleCommand(1.5));

        assertThat(event.type()).isEqualTo(EventType.MAP_UPDATED);
        assertThat(event.map().imageScale()).isEqualTo(1.5);
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        assertThat(map(player, town).imageScale()).isEqualTo(1.5);
        assertThat(map(gm, dungeon).imageScale()).isEqualTo(1.0);
    }

    @Test
    void theScaleIsRoundedToAHundredthOfAPercent() {
        maps.setImageScale(gm, sessionId, town, new ImageScaleCommand(0.333333));
        assertThat(map(gm, town).imageScale()).isEqualTo(0.3333);
    }

    @Test
    void onlyTheGmMayScale() {
        refused(() -> maps.setImageScale(player, sessionId, town, new ImageScaleCommand(2)),
                HttpStatus.FORBIDDEN, "Only the game master");
    }

    @Test
    void theScaleIsLimited() {
        for (double bad : new double[]{0, 0.09, 4.01, -1, Double.NaN, Double.POSITIVE_INFINITY}) {
            refused(() -> maps.setImageScale(gm, sessionId, town, new ImageScaleCommand(bad)),
                    HttpStatus.BAD_REQUEST, "between 10% and 400%");
        }
        refused(() -> maps.setImageScale(gm, sessionId, town, null), HttpStatus.BAD_REQUEST, "between 10% and 400%");
        maps.setImageScale(gm, sessionId, town, new ImageScaleCommand(0.1));
        assertThat(map(gm, town).imageScale()).isEqualTo(0.1);
        maps.setImageScale(gm, sessionId, town, new ImageScaleCommand(4));
        assertThat(map(gm, town).imageScale()).isEqualTo(4.0);
    }

    @Test
    void aNewPictureStartsAtItsNaturalSize() {
        maps.setImageScale(gm, sessionId, town, new ImageScaleCommand(2.5));
        UUID image = TestImages.storeBackground(images, gm, sessionId);

        maps.setImage(gm, sessionId, town, image, 1000, 800);

        assertThat(map(gm, town).imageScale()).isEqualTo(1.0);
    }

    @Test
    void aHiddenMapsScaleIsNotSentToPlayers() {
        BoardEvent event = maps.setImageScale(gm, sessionId, dungeon, new ImageScaleCommand(2));
        assertThat(filter.forPlayers(event)).isNull(); // nothing, not even that it exists
    }

    @Test
    void thePictureIsAtTheTopLeftByDefaultAndTheGmCanMoveIt() {
        assertThat(map(gm, town).imageOffsetX()).isZero();
        assertThat(map(gm, town).imageOffsetY()).isZero();

        BoardEvent event = maps.setImageOffset(gm, sessionId, town, new ImageOffsetCommand(35, -120));

        assertThat(event.type()).isEqualTo(EventType.MAP_UPDATED);
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        assertThat(map(player, town).imageOffsetX()).isEqualTo(35);
        assertThat(map(player, town).imageOffsetY()).isEqualTo(-120);
        assertThat(map(gm, dungeon).imageOffsetX()).isZero();
    }

    @Test
    void onlyTheGmMayMoveThePictureAndItStaysWithinLimits() {
        refused(() -> maps.setImageOffset(player, sessionId, town, new ImageOffsetCommand(1, 1)),
                HttpStatus.FORBIDDEN, "Only the game master");
        refused(() -> maps.setImageOffset(gm, sessionId, town, new ImageOffsetCommand(20_001, 0)),
                HttpStatus.BAD_REQUEST, "at most 20000 pixels");
        refused(() -> maps.setImageOffset(gm, sessionId, town, new ImageOffsetCommand(0, -20_001)),
                HttpStatus.BAD_REQUEST, "at most 20000 pixels");
        refused(() -> maps.setImageOffset(gm, sessionId, town, new ImageOffsetCommand(Integer.MIN_VALUE, 0)),
                HttpStatus.BAD_REQUEST, "at most 20000 pixels");
        refused(() -> maps.setImageOffset(gm, sessionId, town, null), HttpStatus.BAD_REQUEST, "at most 20000 pixels");
        maps.setImageOffset(gm, sessionId, town, new ImageOffsetCommand(-20_000, 20_000));
        assertThat(map(gm, town).imageOffsetX()).isEqualTo(-20_000);
    }

    @Test
    void aNewPictureStartsAtTheTopLeft() {
        maps.setImageOffset(gm, sessionId, town, new ImageOffsetCommand(70, 140));
        UUID image = TestImages.storeBackground(images, gm, sessionId);

        maps.setImage(gm, sessionId, town, image, 1000, 800);

        assertThat(map(gm, town).imageOffsetX()).isZero();
        assertThat(map(gm, town).imageOffsetY()).isZero();
    }

    @Test
    void theGmRemovesThePictureAndTheBoardKeepsItsSize() {
        UUID image = TestImages.storeBackground(images, gm, sessionId);
        maps.setImage(gm, sessionId, town, image, 1000, 800);
        maps.setImageScale(gm, sessionId, town, new ImageScaleCommand(2));
        maps.setImageOffset(gm, sessionId, town, new ImageOffsetCommand(30, 40));

        BoardEvent event = maps.clearImage(gm, sessionId, town);

        assertThat(event.type()).isEqualTo(EventType.MAP_UPDATED);
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        MapBoardDto cleared = map(player, town);
        assertThat(cleared.mapImageId()).isNull();
        assertThat(cleared.imageScale()).isEqualTo(1.0);
        assertThat(cleared.imageOffsetX()).isZero();
        assertThat(cleared.imageOffsetY()).isZero();
        assertThat(cleared.worldWidth()).isEqualTo(1000);
        assertThat(cleared.worldHeight()).isEqualTo(800);
    }

    @Test
    void onlyTheGmMayRemoveThePicture() {
        refused(() -> maps.clearImage(player, sessionId, town), HttpStatus.FORBIDDEN, "Only the game master");
    }

    @Test
    void aHiddenMapsMoveIsNotSentToPlayers() {
        BoardEvent event = maps.setImageOffset(gm, sessionId, dungeon, new ImageOffsetCommand(5, 5));
        assertThat(filter.forPlayers(event)).isNull(); // nothing, not even that it exists
    }

    /**
     * The GM's Undo of a new picture puts back the picture before, lined up as it was, and the board as it was, with
     * what the PCs had explored; the Undo of removing one puts it back where it was.
     */
    @Nested
    class Undo {

        @Autowired
        UndoService undo;
        @Autowired
        TokenCommands tokenCommands;
        @Autowired
        FogService fog;
        @Autowired
        WallCommands wallCommands;
        @Autowired
        FogChangeRecorder recorder;
        @Autowired
        StoredImageRepository storedImages;
        @Autowired
        ObjectCommands objectCommands;
        @Autowired
        DrawingCommands drawingCommands;
        @Autowired
        FloorCommands floorCommands;
        @Autowired
        BoardSettings boardSettings;

        private UUID picture(String name) {
            return TestImages.store(images, sessionId, gm.participantId(), name, ImageType.BACKGROUND);
        }

        /** Aria, the player's PC, at ({@code x}, {@code y}), seeing 6 squares around her. */
        private UUID ariaAt(int x, int y) {
            UUID aria = tokenCommands.addToken(gm, sessionId, town,
                    Dtos.addToken(TokenType.PC, "Aria", null, x, y, "#ff0000", player.participantId(), null))
                    .token().id();
            tokenCommands.setVision(gm, sessionId, town, Dtos.setVision(aria, 6));
            return aria;
        }

        /** What Aria saw around her stays explored once she is gone. */
        private void ariaExploredAround(int x, int y) {
            UUID aria = ariaAt(x, y);
            maps.updateFogSettings(gm, sessionId, town, new FogSettings(true, false));
            tokenCommands.removeToken(gm, sessionId, town, Dtos.removeToken(aria));
            assertThat(fog.context(town).explored().at(x, y)).isTrue();
        }

        private List<UUID> tokensSeenBy(ParticipantPrincipal who) {
            AwaitFog.done(fog);
            return map(who, town).tokens().stream().map(TokenDto::id).toList();
        }

        /** The tokens the players were sent with the town's fog since the {@code from}th change. */
        private List<UUID> revealedToPlayersSince(int from) {
            AwaitFog.done(fog);
            return recorder.changes.subList(from, recorder.changes.size()).stream()
                    .filter(c -> c.mapId().equals(town) && c.players() != null && c.players().fogUpdate() != null)
                    .flatMap(c -> c.players().fogUpdate().revealedTokens().stream())
                    .map(TokenDto::id)
                    .toList();
        }

        @ParameterizedTest(name = "automatic fog: {0}")
        @ValueSource(booleans = {true, false})
        void whatThePcsSeeIsWhatTheySeeNow_notWhatTheySawWhenThePictureChanged(boolean automatic) {
            UUID aria = ariaAt(350, 350);
            maps.updateFogSettings(gm, sessionId, town, new FogSettings(true, automatic));
            UUID undoId = UUID.randomUUID();
            maps.setImage(gm, sessionId, town, picture("cave.png"), 2100, 1400, undoId); // the board keeps its size
            tokenCommands.moveToken(player, sessionId, town, Dtos.moveToken(aria, 1750, 1150, true));
            if (!automatic) {
                wallCommands.recalculateFog(gm, sessionId, town);
            }
            UUID orc = tokenCommands.addToken(gm, sessionId, town,
                    Dtos.addToken(TokenType.NPC, "Orc", null, 490, 350, "#00ff00", null, null)).token().id();
            tokenCommands.setTokenRevealed(gm, sessionId, town, new RevealTokenCommand(orc, true));
            assertThat(tokensSeenBy(player)).contains(aria).doesNotContain(orc); // where Aria no longer looks
            int from = recorder.changes.size();

            undo(gm, undoId);

            assertThat(revealedToPlayersSince(from)).doesNotContain(orc);
            assertThat(tokensSeenBy(player)).contains(aria).doesNotContain(orc);
            assertThat(fog.context(town).visible().at(490, 350)).isFalse();
            // without automatic fog, what the PCs see waits for the GM's Recalculate, as after a new picture
            assertThat(fog.context(town).visible().at(1750, 1150)).isEqualTo(automatic);
            assertThat(fog.context(town).explored().at(490, 350)).isTrue(); // explored before the picture changed
        }

        @Test
        void withoutAutomaticFog_aNewPictureShowsNothingNew_untilTheGmRecalculates() {
            UUID aria = ariaAt(350, 350);
            maps.updateFogSettings(gm, sessionId, town, new FogSettings(true, false));
            tokenCommands.moveToken(player, sessionId, town, Dtos.moveToken(aria, 1750, 1150, true));
            UUID orc = revealedOrcAt(1820, 1150); // in the dark, next to where Aria went
            int from = recorder.changes.size();

            maps.setImage(gm, sessionId, town, picture("cave.png"), 2100, 1400);

            assertThat(revealedToPlayersSince(from)).doesNotContain(orc);
            assertThat(tokensSeenBy(player)).doesNotContain(orc);
            assertThat(fog.context(town).visible().at(1750, 1150)).isFalse();
            assertThat(fog.context(town).explored().at(1750, 1150)).isFalse();

            wallCommands.recalculateFog(gm, sessionId, town);

            assertThat(tokensSeenBy(player)).contains(orc);
        }

        @Test
        void withoutAutomaticFog_theUndoBringsBackWhatWasExplored_butShowsNothingNew_untilTheGmRecalculates() {
            UUID aria = ariaAt(350, 350);
            maps.updateFogSettings(gm, sessionId, town, new FogSettings(true, false));
            UUID undoId = UUID.randomUUID();
            maps.setImage(gm, sessionId, town, picture("cave.png"), 2100, 1400, undoId);
            tokenCommands.moveToken(player, sessionId, town, Dtos.moveToken(aria, 1750, 1150, true));
            UUID orc = revealedOrcAt(1820, 1150);
            int from = recorder.changes.size();

            undo(gm, undoId);

            assertThat(revealedToPlayersSince(from)).doesNotContain(orc);
            assertThat(tokensSeenBy(player)).doesNotContain(orc);
            assertThat(fog.context(town).visible().at(1750, 1150)).isFalse();
            assertThat(fog.context(town).explored().at(1750, 1150)).isFalse();
            assertThat(fog.context(town).explored().at(350, 350)).isTrue(); // explored before the picture changed

            wallCommands.recalculateFog(gm, sessionId, town);

            assertThat(tokensSeenBy(player)).contains(orc);
            assertThat(fog.context(town).explored().at(350, 350)).isTrue();
        }

        private UUID revealedOrcAt(int x, int y) {
            UUID orc = tokenCommands.addToken(gm, sessionId, town,
                    Dtos.addToken(TokenType.NPC, "Orc", null, x, y, "#00ff00", null, null)).token().id();
            tokenCommands.setTokenRevealed(gm, sessionId, town, new RevealTokenCommand(orc, true));
            return orc;
        }

        /**
         * Something explored land would show the players, added or changed around (700, 700) after the picture
         * changed, where nothing was explored then; its id.
         */
        private UUID shownOnExploredLand(String change, UUID secretDoor) {
            return switch (change) {
                case "door" -> wallCommands.addWall(gm, sessionId, town,
                        Dtos.addWall(630, 770, 770, 770, WallKind.DOOR)).getFirst().wall().id();
                case "revealed object" -> {
                    UUID chest = objectCommands.addObject(gm, sessionId, town,
                            new AddObjectCommand("Chest", null, 700, 700, 1, 1, false, null, null)).object().id();
                    objectCommands.updateObject(gm, sessionId, town, Dtos.updateObject(chest, "Chest", null, 1, 1,
                            false, true, false, false, null, null, null, null, null, null));
                    yield chest;
                }
                case "drawing" -> drawingCommands.addStroke(gm, sessionId, town,
                        Dtos.addStroke("#000000", 3, List.of(660.0, 660.0, 740.0, 740.0))).stroke().id();
                case "floor" -> floorCommands.addFloor(gm, sessionId, town, new FloorCommand(UUID.randomUUID(),
                        "Planks", List.of(630.0, 630.0, 770.0, 630.0, 770.0, 770.0, 630.0, 770.0),
                        TestImages.store(images, sessionId, gm.participantId(), "planks.png", ImageType.FLOOR),
                        16, 0, 0, 0, 0, 1)).floor().id();
                case "found secret door" -> {
                    wallCommands.revealSecretDoor(gm, sessionId, town, new WallIdCommand(secretDoor, null));
                    yield secretDoor;
                }
                default -> throw new IllegalArgumentException(change);
            };
        }

        /** The ids of the walls, objects, drawings and floors the players are shown on the town. */
        private List<UUID> shownToPlayers() {
            MapBoardDto shown = map(player, town);
            return Stream.of(shown.walls().stream().map(WallDto::id), shown.objects().stream().map(MapObjectDto::id),
                    shown.strokes().stream().map(StrokeDto::id), shown.floors().stream().map(FloorDto::id))
                    .flatMap(ids -> ids).toList();
        }

        @ParameterizedTest(name = "{0}")
        @ValueSource(strings = {"door", "revealed object", "drawing", "floor", "found secret door"})
        void withSomethingExploredLandShowsAddedOrChangedSince_theFogStartsOver(String change) {
            // a secret door at the edge of what Aria sees, which the players take for a wall
            UUID secretDoor = wallCommands.addWall(gm, sessionId, town,
                    Dtos.addWall(840, 600, 840, 800, WallKind.SECRET_DOOR)).getFirst().wall().id();
            ariaExploredAround(700, 700);
            UUID undoId = UUID.randomUUID();
            maps.setImage(gm, sessionId, town, picture("cave.png"), 1400, 1400, undoId);
            UUID added = shownOnExploredLand(change, secretDoor);

            undo(gm, undoId);

            assertThat(map(gm, town).worldWidth()).isEqualTo(2100);
            assertThat(fog.context(town).explored().at(700, 700)).isFalse();
            assertThat(shownToPlayers()).doesNotContain(added);
        }

        @Test
        void withSomethingExploredLandShowsAddedOnTheSamePictureAgain_theFogStartsOver() {
            ariaExploredAround(700, 700);
            UUID cave = picture("cave.png");
            UUID undoId = UUID.randomUUID();
            maps.setImage(gm, sessionId, town, cave, 1400, 1400, undoId);
            UUID door = shownOnExploredLand("door", null);
            maps.setImage(gm, sessionId, town, picture("forest.png"), 1400, 1400);
            maps.setImage(gm, sessionId, town, cave, 1400, 1400); // cave again, on the board the first change left

            undo(gm, undoId);

            assertThat(fog.context(town).explored().at(700, 700)).isFalse();
            assertThat(shownToPlayers()).doesNotContain(door);
        }

        /** The object is where it was: only its picture has another file. */
        @ParameterizedTest
        @ValueSource(booleans = {false, true})
        void aSmallerFileOfAnObjectsPictureSince_keepsTheFog(boolean alsoTakenBack) {
            UUID chest = images.store(gm, sessionId, new MockMultipartFile("file", "chest.png", "image/png",
                    TestImages.pngWithData(40, 30, new byte[900])), ImageType.OBJECT);
            objectCommands.addObject(gm, sessionId, town,
                    new AddObjectCommand("Chest", chest, 140, 140, 1, 1, false, null, null));
            ariaExploredAround(700, 700);
            UUID undoId = UUID.randomUUID();
            maps.setImage(gm, sessionId, town, picture("cave.png"), 1400, 1400, undoId);
            UUID small = images.makeSmaller(sessionId, chest, new MockMultipartFile("file", "x.png", "image/png",
                    TestImages.pngWithData(40, 30, new byte[90]))).imageId();
            if (alsoTakenBack) {
                images.putOriginalBack(sessionId, chest, small);
            }

            undo(gm, undoId);

            assertThat(fog.context(town).explored().at(700, 700)).isTrue();
        }

        @Test
        void tokensAndThePlayersOwnDrawingsSince_keepTheFog() {
            ariaExploredAround(700, 700);
            UUID undoId = UUID.randomUUID();
            maps.setImage(gm, sessionId, town, picture("cave.png"), 1400, 1400, undoId);
            boardSettings.updateSettings(gm, sessionId, Dtos.settings(false, false, true));
            drawingCommands.addStroke(player, sessionId, town,
                    Dtos.addStroke("#000000", 3, List.of(660.0, 660.0, 740.0, 740.0)));
            revealedOrcAt(700, 700);

            undo(gm, undoId);

            assertThat(fog.context(town).explored().at(700, 700)).isTrue();
        }

        @Test
        void afterTheExplorationWasReset_theFogStartsOver() {
            ariaExploredAround(700, 700);
            UUID undoId = UUID.randomUUID();
            maps.setImage(gm, sessionId, town, picture("cave.png"), 1400, 1400, undoId);
            fog.resetExploration(town);

            undo(gm, undoId);

            assertThat(map(gm, town).worldWidth()).isEqualTo(2100);
            assertThat(fog.context(town).explored().at(700, 700)).isFalse();
        }

        @Test
        void afterAnotherPicture_theFogStartsOver() {
            ariaExploredAround(700, 700);
            UUID undoId = UUID.randomUUID();
            maps.setImage(gm, sessionId, town, picture("cave.png"), 1400, 1400, undoId);
            maps.setImage(gm, sessionId, town, picture("forest.png"), 1400, 1400);

            undo(gm, undoId);

            assertThat(map(gm, town).mapImageId()).isNull();
            assertThat(map(gm, town).worldWidth()).isEqualTo(2100);
            assertThat(fog.context(town).explored().at(700, 700)).isFalse();
        }

        @Test
        void onTheSamePictureAgain_theFogComesBack() {
            ariaExploredAround(700, 700);
            UUID cave = picture("cave.png");
            UUID undoId = UUID.randomUUID();
            maps.setImage(gm, sessionId, town, cave, 1400, 1400, undoId);
            UUID removal = UUID.randomUUID();
            maps.clearImage(gm, sessionId, town, removal);
            undo(gm, removal); // cave again, on the board the first change left

            undo(gm, undoId);

            assertThat(fog.context(town).explored().at(700, 700)).isTrue();
        }

        private List<BoardEvent> undo(ParticipantPrincipal who, UUID undoId) {
            return undo.restore(who, sessionId, new RestoreCommand(undoId));
        }

        @Test
        void aReplacedPictureComesBackLinedUpAsItWas_andTheBoardWithIt() {
            UUID first = picture("first.png");
            maps.setImage(gm, sessionId, town, first, 1400, 1050);
            maps.setImageScale(gm, sessionId, town, new ImageScaleCommand(1.5));
            maps.setImageOffset(gm, sessionId, town, new ImageOffsetCommand(35, -70));
            maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(2, 1, 0, 0)); // the corner moves up and left
            UUID undoId = UUID.randomUUID();
            maps.setImage(gm, sessionId, town, picture("second.png"), 700, 700, undoId);
            assertThat(map(gm, town).worldWidth()).isEqualTo(700);

            List<BoardEvent> events = undo(gm, undoId);

            assertThat(events).extracting(BoardEvent::type).containsExactly(EventType.MAP_UPDATED);
            assertThat(filter.forPlayers(events.getFirst())).isEqualTo(events.getFirst());
            MapBoardDto back = map(player, town);
            assertThat(back.mapImageId()).isEqualTo(first);
            assertThat(back.imageScale()).isEqualTo(1.5);
            assertThat(back.imageOffsetX()).isEqualTo(35);
            assertThat(back.imageOffsetY()).isEqualTo(-70);
            assertThat(back.originX()).isEqualTo(-140);
            assertThat(back.originY()).isEqualTo(-70);
            assertThat(back.worldWidth()).isEqualTo(1400 + 140);
            assertThat(back.worldHeight()).isEqualTo(1050 + 70);
        }

        @Test
        void theFirstPictureGoesAgain_andTheBoardIsAsBefore() {
            UUID undoId = UUID.randomUUID();
            maps.setImage(gm, sessionId, town, picture("first.png"), 700, 700, undoId);

            undo(gm, undoId);

            MapBoardDto back = map(gm, town);
            assertThat(back.mapImageId()).isNull();
            assertThat(back.worldWidth()).isEqualTo(2100);
            assertThat(back.worldHeight()).isEqualTo(1400);
        }

        @Test
        void whatThePcsHadExploredComesBack() {
            UUID pc = tokenCommands.addToken(gm, sessionId, town,
                    Dtos.addToken(TokenType.PC, "Aria", null, 700, 700, "#ff0000", player.participantId(), null))
                    .token().id();
            tokenCommands.setVision(gm, sessionId, town, Dtos.setVision(pc, 6));
            maps.updateFogSettings(gm, sessionId, town, new FogSettings(true, false));
            tokenCommands.removeToken(gm, sessionId, town, Dtos.removeToken(pc)); // what Aria saw stays explored
            assertThat(fog.context(town).explored().at(700, 700)).isTrue();
            UUID undoId = UUID.randomUUID();
            maps.setImage(gm, sessionId, town, picture("cave.png"), 1400, 1400, undoId);
            assertThat(fog.context(town).explored().at(700, 700)).isFalse(); // the fog starts over

            undo(gm, undoId);

            assertThat(fog.context(town).explored().at(700, 700)).isTrue();
            var shown = map(player, town).fog();
            assertThat(shown.cols() * shown.cellSize()).isGreaterThanOrEqualTo(2100); // the board before
        }

        @Test
        void withoutFogKeptTheFogStartsOverOnTheBoardPutBack() {
            maps.updateFogSettings(gm, sessionId, town, new FogSettings(true, false));
            fog.resetExploration(town); // no fog state is kept
            UUID undoId = UUID.randomUUID();
            maps.setImage(gm, sessionId, town, picture("cave.png"), 700, 700, undoId);

            undo(gm, undoId);

            assertThat(map(gm, town).worldWidth()).isEqualTo(2100);
            var shown = map(player, town).fog();
            assertThat(shown.cols() * shown.cellSize()).isGreaterThanOrEqualTo(2100);
            assertThat(fog.context(town).explored().cardinality()).isZero();
        }

        @Test
        void aRemovedPictureComesBackWhereItWas_onTheBoardAsItIsNow() {
            UUID first = picture("first.png");
            maps.setImage(gm, sessionId, town, first, 1400, 1050);
            maps.setImageScale(gm, sessionId, town, new ImageScaleCommand(2));
            maps.setImageOffset(gm, sessionId, town, new ImageOffsetCommand(30, 40));
            UUID undoId = UUID.randomUUID();
            maps.clearImage(gm, sessionId, town, undoId);
            maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(0, 0, 1, 0));

            undo(gm, undoId);

            MapBoardDto back = map(gm, town);
            assertThat(back.mapImageId()).isEqualTo(first);
            assertThat(back.imageScale()).isEqualTo(2.0);
            assertThat(back.imageOffsetX()).isEqualTo(30);
            assertThat(back.imageOffsetY()).isEqualTo(40);
            assertThat(back.worldWidth()).isEqualTo(1470);
        }

        @Test
        void onlyTheGmWhoChangedItPutsItBack_once() {
            UUID undoId = UUID.randomUUID();
            maps.setImage(gm, sessionId, town, picture("first.png"), 1400, 1050, undoId);

            refused(() -> undo(player, undoId), HttpStatus.FORBIDDEN, "Only the one who deleted it");
            undo(gm, undoId);
            refused(() -> undo(gm, undoId), HttpStatus.NOT_FOUND, "Too late");
            assertThat(map(gm, town).mapImageId()).isNull();
        }

        @Test
        void aPictureTheCampaignNoLongerHasDoesNotComeBack_howeverItWent() {
            UUID first = picture("first.png");
            maps.setImage(gm, sessionId, town, first, 1400, 1050);
            UUID undoId = UUID.randomUUID();
            maps.setImage(gm, sessionId, town, picture("second.png"), 700, 700, undoId);
            storedImages.deleteById(first); // not through the campaign, which would tell the undo

            undo(gm, undoId);

            assertThat(map(gm, town).mapImageId()).isNull();
            assertThat(map(gm, town).worldWidth()).isEqualTo(1400);
        }

        @Test
        void aPictureDeletedMeanwhileDoesNotComeBack_butTheBoardDoes() {
            UUID first = picture("first.png");
            maps.setImage(gm, sessionId, town, first, 1400, 1050);
            UUID undoId = UUID.randomUUID();
            maps.setImage(gm, sessionId, town, picture("second.png"), 700, 700, undoId);
            images.delete(sessionId, first);

            undo(gm, undoId);

            MapBoardDto back = map(gm, town);
            assertThat(back.mapImageId()).isNull();
            assertThat(back.worldWidth()).isEqualTo(1400);
        }
    }
}
