package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.ImageOffsetCommand;
import se.eris.rrpg.remoterpg.dto.ImageScaleCommand;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.ResizeMapCommand;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.UndoService;
import se.eris.rrpg.remoterpg.service.WallCommands;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.List;
import java.util.UUID;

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
            assertThat(fog.context(town).visible().at(1750, 1150)).isTrue();
            assertThat(fog.context(town).explored().at(490, 350)).isTrue(); // explored before the picture changed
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
