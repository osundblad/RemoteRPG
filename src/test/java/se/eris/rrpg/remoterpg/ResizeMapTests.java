package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.ResizeMapCommand;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/** The GM grows or shrinks the board of a map by whole squares on any side, independently of its picture. */
@ApplicationTest
class ResizeMapTests {

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    MapService maps;
    @Autowired
    GameMapRepository mapRows;
    @Autowired
    PlayerFilter filter;
    @Autowired
    FogService fog;
    @Autowired
    ImageService images;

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
    void aMapStartsAtThirtyByTwentySquaresAndTheSizeIsInTheSnapshot() {
        assertThat(map(gm, town).worldWidth()).isEqualTo(2100);
        assertThat(map(gm, town).worldHeight()).isEqualTo(1400);
        assertThat(map(player, town).worldWidth()).isEqualTo(2100);
    }

    @Test
    void theGmGrowsOneMapToTheRightAndDownAndPlayersSeeIt() {
        BoardEvent event = maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(0, 0, 10, 5));

        assertThat(event.type()).isEqualTo(EventType.MAP_UPDATED);
        assertThat(event.map().worldWidth()).isEqualTo(2800);
        assertThat(event.map().originX()).isZero();
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        assertThat(map(player, town).worldWidth()).isEqualTo(2800);
        assertThat(map(player, town).worldHeight()).isEqualTo(1750);
        assertThat(map(gm, dungeon).worldWidth()).isEqualTo(2100); // other maps are not touched
    }

    @Test
    void growingUpAndLeftMovesTheCornerAndLeavesTheContentWhereItIs() {
        tokenCommands.addToken(gm, sessionId, town,
                Dtos.addToken(TokenType.NPC, "Orc", null, 105, 105, "#00ff00", null, null));

        maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(2, 3, 1, 0));

        MapBoardDto grown = map(gm, town);
        assertThat(grown.originX()).isEqualTo(-140);
        assertThat(grown.originY()).isEqualTo(-210);
        assertThat(grown.worldWidth()).isEqualTo(2100 + 3 * 70);
        assertThat(grown.worldHeight()).isEqualTo(1400 + 3 * 70);
        assertThat(grown.tokens().get(0).x()).isEqualTo(105);
        assertThat(grown.tokens().get(0).y()).isEqualTo(105);
    }

    /** Moving one side out and the other in by as much keeps the size, but the board moves. */
    @Test
    void movingBothSidesTheSameWayMovesTheBoard() {
        maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(2, -1, -2, 1));

        MapBoardDto moved = map(gm, town);
        assertThat(moved.originX()).isEqualTo(-140);
        assertThat(moved.originY()).isEqualTo(70);
        assertThat(moved.worldWidth()).isEqualTo(2100);
        assertThat(moved.worldHeight()).isEqualTo(1400);
    }

    @Test
    void onlyTheGmMayResize() {
        refused(() -> maps.resizeMap(player, sessionId, town, new ResizeMapCommand(0, 0, 1, 1)),
                HttpStatus.FORBIDDEN, "Only the game master");
    }

    @Test
    void theBoardIsAtLeastOneAndAtMostTwoHundredSquares() {
        refused(() -> maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(-15, 0, -15, 0)),
                HttpStatus.BAD_REQUEST, "at least one square");
        refused(() -> maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(0, 90, 0, 91)),
                HttpStatus.BAD_REQUEST, "at most 200 squares");
        refused(() -> maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(Integer.MIN_VALUE, 0, 0, 0)),
                HttpStatus.BAD_REQUEST, "A side can move at most 200 squares");
        refused(() -> maps.resizeMap(gm, sessionId, town, null), HttpStatus.BAD_REQUEST, "Missing board size");
        maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(100, 90, 70, 90));
        assertThat(map(gm, town).worldWidth()).isEqualTo(14_000);
        assertThat(map(gm, town).worldHeight()).isEqualTo(14_000);
    }

    @Test
    void eachSideMovesAtMostTwoHundredSquares_soNothingOverflows() {
        refused(() -> maps.resizeMap(gm, sessionId, town,
                new ResizeMapCommand(31_000_000, 0, -30_999_999, 0)),
                HttpStatus.BAD_REQUEST, "A side can move at most 200 squares");
        assertThat(map(gm, town).originX()).isZero();
    }

    @Test
    void theBoardCannotBeMovedPastWhereAnythingCanBePlaced() {
        // Growing on the left, then shrinking on the right, keeps the size but moves the board left, step by step.
        int refusedAt = -1;
        for (int step = 0; step < 20 && refusedAt < 0; step++) {
            try {
                maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(150, 0, 0, 0));
                maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(0, 0, -150, 0));
            } catch (ResponseStatusException e) {
                assertThat(e.getStatusCode().value()).isEqualTo(400);
                refusedAt = step;
            }
        }

        assertThat(refusedAt).isPositive();
        assertThat(map(gm, town).originX()).isGreaterThanOrEqualTo(-100_000);
    }

    @Test
    void aBoardLargerThanTwoHundredSquaresMayStillShrink_butNotGrow() {
        GameMap large = mapRows.findById(town).orElseThrow(); // squares are 70 pixels
        large.setWorldWidth(250 * 70);
        mapRows.save(large);

        maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(0, 0, -10, 0));
        assertThat(map(gm, town).worldWidth()).isEqualTo(240 * 70);
        refused(() -> maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(0, 0, 1, 0)),
                HttpStatus.BAD_REQUEST, "at most 200 squares");
    }

    @Test
    void growingKeepsWhatThePcsHaveExploredAndRevealsNothingNew() {
        UUID pc = tokenCommands.addToken(gm, sessionId, town,
                Dtos.addToken(TokenType.PC, "Aria", null, 700, 700, "#ff0000", player.participantId(), null))
                .token().id();
        tokenCommands.setVision(gm, sessionId, town, Dtos.setVision(pc, 6));
        maps.updateFogSettings(gm, sessionId, town, new FogSettings(true, false));
        FogContext before = fog.context(town);
        assertThat(before.explored().at(700, 700)).isTrue();
        int exploredCells = before.explored().cardinality();

        maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(3, 2, 3, 2));

        var dto = map(player, town).fog();
        assertThat(dto.originX()).isEqualTo(-210);
        assertThat(dto.originY()).isEqualTo(-140);
        assertThat(dto.cols() * dto.cellSize()).isGreaterThanOrEqualTo(2100 + 6 * 70);
        FogContext after = fog.context(town);
        assertThat(after.explored().at(700, 700)).isTrue();
        assertThat(after.visible().at(700, 700)).isTrue();
        assertThat(after.explored().at(-100, -100)).isFalse();
        assertThat(after.explored().cardinality()).isEqualTo(exploredCells);
    }

    @Test
    void afterTheExplorationWasReset_withoutAutomaticFog_resizingRevealsNothing() {
        UUID pc = tokenCommands.addToken(gm, sessionId, town,
                Dtos.addToken(TokenType.PC, "Aria", null, 700, 700, "#ff0000", player.participantId(), null))
                .token().id();
        tokenCommands.setVision(gm, sessionId, town, Dtos.setVision(pc, 6));
        maps.updateFogSettings(gm, sessionId, town, new FogSettings(true, false));
        fog.resetExploration(town); // the players see nothing until the GM recalculates

        maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(1, 1, 1, 1));

        var dto = map(player, town).fog();
        assertThat(dto.originX()).isEqualTo(-70);
        FogContext after = fog.context(town);
        assertThat(after.visible().at(700, 700)).isFalse();
        assertThat(after.explored().cardinality()).isZero();
    }

    @Test
    void shrinkingFromTheTopAndLeftMovesTheCornerInwardAndLeavesTheContentWhereItIs() {
        tokenCommands.addToken(gm, sessionId, town,
                Dtos.addToken(TokenType.NPC, "Orc", null, 805, 805, "#00ff00", null, null));

        BoardEvent event = maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(-10, -5, -2, 1));

        assertThat(event.map().originX()).isEqualTo(700);
        assertThat(event.map().originY()).isEqualTo(350);
        assertThat(event.map().worldWidth()).isEqualTo(2100 - 12 * 70);
        assertThat(event.map().worldHeight()).isEqualTo(1400 - 4 * 70);
        MapBoardDto shrunk = map(player, town);
        assertThat(shrunk.originX()).isEqualTo(700);
        assertThat(map(gm, town).tokens().get(0).x()).isEqualTo(805);
        maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(0, 0, -17, 0)); // leaves exactly one square
        assertThat(map(gm, town).worldWidth()).isEqualTo(70);
    }

    @Test
    void shrinkingKeepsWhatThePcsHaveExploredOnTheRemainingSquares() {
        UUID pc = tokenCommands.addToken(gm, sessionId, town,
                Dtos.addToken(TokenType.PC, "Aria", null, 700, 700, "#ff0000", player.participantId(), null))
                .token().id();
        tokenCommands.setVision(gm, sessionId, town, Dtos.setVision(pc, 6));
        maps.updateFogSettings(gm, sessionId, town, new FogSettings(true, false));
        assertThat(fog.context(town).explored().at(700, 700)).isTrue();

        maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(-5, -5, 0, 0));

        var dto = map(player, town).fog();
        assertThat(dto.originX()).isEqualTo(350);
        assertThat(dto.originY()).isEqualTo(350);
        FogContext after = fog.context(town);
        assertThat(after.explored().at(700, 700)).isTrue();
        assertThat(after.visible().at(700, 700)).isTrue();
        assertThat(after.explored().at(300, 300)).isFalse(); // no longer on the board
    }

    @Test
    void growingByNothingChangesNothing() {
        BoardEvent event = maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(0, 0, 0, 0));
        assertThat(event.map().worldWidth()).isEqualTo(2100);
        assertThat(event.map().originX()).isZero();
    }

    @Test
    void anewPictureMakesTheBoardThePictureAgain() {
        maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(2, 2, 0, 0));
        UUID image = TestImages.storeBackground(images, gm, sessionId);

        maps.setImage(gm, sessionId, town, image, 1400, 700);

        assertThat(map(gm, town).originX()).isZero();
        assertThat(map(gm, town).originY()).isZero();
    }

    @Test
    void resizingAHiddenMapIsNotSentToPlayers() {
        BoardEvent event = maps.resizeMap(gm, sessionId, dungeon, new ResizeMapCommand(0, 0, 10, 5));
        assertThat(filter.forPlayers(event)).isNull(); // nothing, not even that it exists
    }
}
