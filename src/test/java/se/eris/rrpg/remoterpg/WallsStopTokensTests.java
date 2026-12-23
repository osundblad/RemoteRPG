package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.BoardPoint;
import se.eris.rrpg.remoterpg.domain.TokenSnap;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MapTokenSnapCommand;
import se.eris.rrpg.remoterpg.dto.MapWallsStopCommand;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.UpdateTokenCommand;
import se.eris.rrpg.remoterpg.dto.WallIdCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenApproaches;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.WallCommands;

import tools.jackson.databind.json.JsonMapper;

import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * Walls stop the tokens the players drag across them, on the maps whose GM says so (new maps do): the token stops at
 * the last spot before the first wall on its way, whatever walls the player knows of. The GM's own drags pass.
 */
@ApplicationTest
class WallsStopTokensTests {

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    WallCommands wallCommands;
    @Autowired
    MapService maps;
    @Autowired
    FogService fog;
    @Autowired
    JsonMapper jsonMapper;
    @Autowired
    TokenApproaches approaches;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;
    /** The player's PC, in the middle of the second square of the second row. */
    UUID pc;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Walls", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        mapId = campaign.mapId();
        player = campaign.player();
        maps.setTokenSnap(gm, sessionId, mapId, new MapTokenSnapCommand(TokenSnap.GRID));
        pc = tokenCommands.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.PC, "Hero", null, 105, 105,
                "#ff0000", player.participantId(), null)).token().id();
    }

    /** A wall, door or window down the board at x = 210, the right edge of the third column of squares. */
    private UUID wallAt210(WallKind kind) {
        return wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(210, 0, 210, 700, kind)).getFirst().wall()
                .id();
    }

    private TokenDto dropped(ParticipantPrincipal who, double x, double y) {
        return tokenCommands.moveToken(who, sessionId, mapId, Dtos.moveToken(pc, x, y, true)).token();
    }

    private TokenDto resized(double size) {
        return tokenCommands.updateToken(player, sessionId, mapId, new UpdateTokenCommand(pc, "Hero", "#ff0000", null,
                size)).token();
    }

    private MapBoardDto mapOf(ParticipantPrincipal who) {
        AwaitFog.done(fog);
        return board(snapshots, who, sessionId).maps().stream().filter(m -> m.id().equals(mapId)).findFirst()
                .orElseThrow();
    }

    @Test
    void aNewMapHasWallsStopTheTokens() {
        UUID cellar = maps.addMap(gm, sessionId, new AddMapCommand("Cellar")).map().id();

        assertThat(mapOf(player).wallsStopTokens()).isTrue();
        assertThat(board(snapshots, gm, sessionId).maps()).filteredOn(m -> m.id().equals(cellar)).singleElement()
                .extracting(MapBoardDto::wallsStopTokens).isEqualTo(true);
    }

    @Test
    void tokensGoRoundWallsByDefault_andTheGmSetsThatApartFromWhetherWallsStopThem() {
        assertThat(mapOf(player).wallsRouteTokens()).isTrue();

        BoardEvent off = maps.setWallsStopTokens(gm, sessionId, mapId, new MapWallsStopCommand(null, false));

        assertThat(off.map().wallsRouteTokens()).isFalse();
        assertThat(off.map().wallsStopTokens()).isTrue();
        assertThat(mapOf(player).wallsRouteTokens()).isFalse();
        maps.setWallsStopTokens(gm, sessionId, mapId, new MapWallsStopCommand(false, null));
        assertThat(mapOf(gm)).extracting(MapBoardDto::wallsStopTokens, MapBoardDto::wallsRouteTokens)
                .containsExactly(false, false);
    }

    @Test
    void aPlayersTokenStopsInTheLastSquareBeforeTheWall() {
        wallAt210(WallKind.WALL);

        assertThat(dropped(player, 385, 105)).extracting(TokenDto::x, TokenDto::y).containsExactly(175.0, 105.0);
        // Stopped, it stays there: no step of a later drag starts from beyond the wall.
        assertThat(mapOf(gm).tokens()).filteredOn(t -> t.id().equals(pc)).singleElement()
                .extracting(TokenDto::x).isEqualTo(175.0);
    }

    @Test
    void theGmDragsTokensThroughWalls() {
        wallAt210(WallKind.WALL);

        assertThat(dropped(gm, 385, 105)).extracting(TokenDto::x).isEqualTo(385.0);
    }

    @Test
    void wallsStopTheGmsDragOnlyWhenTheGmAsksForIt_whateverTheMapSays() {
        wallAt210(WallKind.WALL);
        maps.setWallsStopTokens(gm, sessionId, mapId, new MapWallsStopCommand(false, null));

        assertThat(tokenCommands.moveToken(gm, sessionId, mapId,
                new MoveTokenCommand(pc, 385, 105, null, true, null, true, null)).token().x()).isEqualTo(175);
        assertThat(dropped(gm, 385, 105).x()).isEqualTo(385);
    }

    @Test
    void aPlayerCannotAskForWallsNotToStopTheirToken() {
        wallAt210(WallKind.WALL);

        assertThat(tokenCommands.moveToken(player, sessionId, mapId,
                new MoveTokenCommand(pc, 385, 105, null, true, null, false, true)).token().x()).isEqualTo(175);
    }

    @Test
    void aClosedDoorStopsTheToken_andOnceOpenedLetsItThrough() {
        UUID door = wallAt210(WallKind.DOOR);
        assertThat(dropped(player, 385, 105)).extracting(TokenDto::x).isEqualTo(175.0);

        wallCommands.toggleDoor(gm, sessionId, mapId, new WallIdCommand(door));

        assertThat(dropped(player, 385, 105)).extracting(TokenDto::x).isEqualTo(385.0);
    }

    @Test
    void aWallThePlayerHasNotSeenStopsTheTokenToo() {
        tokenCommands.setVision(gm, sessionId, mapId, Dtos.setVision(pc, 1));
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, false));
        wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(1050, 0, 1050, 700, WallKind.WALL));
        assertThat(mapOf(player).walls()).isEmpty();

        assertThat(dropped(player, 1225, 105)).extracting(TokenDto::x).isEqualTo(1015.0);
    }

    @Test
    void aPlayersTokenResizedNextToAWallStaysOnItsSide() {
        wallAt210(WallKind.WALL);

        // Grown to four squares its middle would be on the wall's line; stepped off it and shrunk again, past it.
        TokenDto grown = resized(4);
        TokenDto moved = dropped(player, 350, grown.y());
        TokenDto after = resized(1);

        assertThat(grown.x()).isLessThan(210);
        assertThat(moved.x()).isLessThan(210);
        assertThat(after.x()).isLessThan(210);
    }

    @Test
    void theGmResizesTokensWhereverTheyLand() {
        wallAt210(WallKind.WALL);

        assertThat(tokenCommands.updateToken(gm, sessionId, mapId, new UpdateTokenCommand(pc, "Hero", "#ff0000", null,
                4.0)).token().x()).isEqualTo(210.0);
    }

    @Test
    void aPlayersTokenCannotCreepUpToAWallAndSlipThrough() {
        maps.setTokenSnap(gm, sessionId, mapId, new MapTokenSnapCommand(TokenSnap.FREE));
        wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(-100_000, 0, 100_000, 0, WallKind.WALL));
        dropped(gm, -99_000, 35);

        TokenDto first = dropped(player, 99_000, -35);
        TokenDto second = dropped(player, 99_965, -first.y());
        TokenDto through = dropped(player, second.x(), -20_000);

        assertThat(first.y()).isPositive();
        assertThat(second.y()).isPositive();
        assertThat(through.y()).isPositive();
    }

    @ParameterizedTest
    @MethodSource("intoTheRoom")
    void aPlayersTokenCannotSlideAlongAWallIntoARoomByItsCorner(List<double[]> drops) {
        maps.setTokenSnap(gm, sessionId, mapId, new MapTokenSnapCommand(TokenSnap.FREE));
        double[][] room = {{0, 0}, {300, 100}, {200, 400}, {-100, 300}};
        for (int i = 0; i < room.length; i++) {
            double[] a = room[i];
            double[] b = room[(i + 1) % room.length];
            wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(a[0], a[1], b[0], b[1], WallKind.WALL));
        }
        dropped(gm, drops.getFirst()[0], drops.getFirst()[1]);

        TokenDto at = null;
        for (double[] drop : drops.subList(1, drops.size())) {
            at = dropped(player, drop[0], drop[1]);
        }

        assertThat(inside(room, at.x(), at.y())).as("at %s, %s", at.x(), at.y()).isFalse();
    }

    @Test
    void aPlayersTokenCannotComeToRestAHairFromAWall_whereItsSightWouldSlipPast() {
        maps.setTokenSnap(gm, sessionId, mapId, new MapTokenSnapCommand(TokenSnap.FREE));
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, true));
        tokenCommands.setVision(gm, sessionId, mapId, Dtos.setVision(pc, 12));
        // A long slanting wall; the PC's room is above it, a short wall in the room below.
        wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(0, 0, 3500, 1400, WallKind.WALL));
        UUID hidden = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(2200, 560, 2350, 620, WallKind.WALL))
                .getFirst().wall().id();
        dropped(gm, 1000, 1000);
        TokenDto near = dropped(player, 2162, 866);

        // A spot a hair from the wall's line, on the PC's side, where the fog's sums would let its sight through.
        TokenDto hair = dropped(player, 2162.2252603110396, 864.8901041244159);

        assertThat(near.x()).isEqualTo(2162.0);
        assertThat(hair.x()).isEqualTo(2162.0);
        assertThat(hair.y()).isEqualTo(866.0);
        assertThat(mapOf(player).walls()).noneMatch(w -> w.id().equals(hidden));
    }

    static Stream<List<double[]>> intoTheRoom() {
        return Stream.of(
                List.of(new double[] {363.1391729551742, 51.04639098505807},
                        new double[] {333.1391729551742, 111.04639098505807},
                        new double[] {212.53807264870187, 70.84602421623396}, new double[] {100, 200}),
                List.of(new double[] {374.92, 128.04}, new double[] {299.99999999999994, 99.99999999999997},
                        new double[] {100, 200}));
    }

    /** Whether the point is inside the convex room, its corners going round one way. */
    private static boolean inside(double[][] room, double x, double y) {
        for (int i = 0; i < room.length; i++) {
            double[] a = room[i];
            double[] b = room[(i + 1) % room.length];
            if ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) <= 0) {
                return false;
            }
        }
        return true;
    }

    @Test
    void theStepsOfADragAreRelayedWhereThePlayerHasThem_onlyTheDropStops() {
        wallAt210(WallKind.WALL);

        BoardEvent step = tokenCommands.moveToken(player, sessionId, mapId, Dtos.moveToken(pc, 300, 105, false));

        assertThat(step.token().x()).isEqualTo(300.0);
    }

    @Test
    void onAMapWithoutTheOption_theTokenGoesThroughWalls() {
        wallAt210(WallKind.WALL);

        BoardEvent event = maps.setWallsStopTokens(gm, sessionId, mapId, new MapWallsStopCommand(false, null));

        assertThat(event.map().wallsStopTokens()).isFalse();
        assertThat(mapOf(player).wallsStopTokens()).isFalse();
        assertThat(dropped(player, 385, 105)).extracting(TokenDto::x).isEqualTo(385.0);
    }

    @Test
    void onlyTheGmSetsWhetherWallsStopTokens_andSaysWhich() {
        refused(() -> maps.setWallsStopTokens(player, sessionId, mapId, new MapWallsStopCommand(false, null)),
                HttpStatus.FORBIDDEN, "game master");
        refused(() -> maps.setWallsStopTokens(gm, sessionId, mapId, new MapWallsStopCommand(null, null)),
                HttpStatus.BAD_REQUEST, "Whether walls stop tokens, or whether tokens go round them, is required");
        refused(() -> maps.setWallsStopTokens(gm, sessionId, mapId, null), HttpStatus.BAD_REQUEST,
                "Whether walls stop tokens, or whether tokens go round them, is required");
        assertThat(mapOf(gm).wallsStopTokens()).isTrue();
    }

    /**
     * With Half placement a PC may stand in an open doorway, its center on the door's line. Once the GM closes the door,
     * it may leave the doorway to the side it came from only, never through the door.
     */
    @Nested
    class DoorClosedOnAToken {

        /** The door at x = 210 from y = 70 to y = 140, between two walls, opened. */
        private UUID openDoor() {
            return openDoor(140);
        }

        /** The door at x = 210 from y = 70 to {@code end}, between two walls, opened. */
        private UUID openDoor(double end) {
            maps.setTokenSnap(gm, sessionId, mapId, new MapTokenSnapCommand(TokenSnap.HALF));
            wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(210, 0, 210, 70, WallKind.WALL));
            wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(210, end, 210, 700, WallKind.WALL));
            UUID door = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(210, 70, 210, end, WallKind.DOOR))
                    .getFirst().wall().id();
            wallCommands.toggleDoor(gm, sessionId, mapId, new WallIdCommand(door));
            return door;
        }

        private void close(UUID door) {
            wallCommands.toggleDoor(gm, sessionId, mapId, new WallIdCommand(door));
        }

        @Test
        void whereATokenInTheDoorwayCameFromGoesWithItsMap() {
            openDoor();
            dropped(player, 210, 105);
            BoardPoint doorway = new BoardPoint(210, 105);
            assertThat(approaches.cameFrom(pc, doorway)).isNotNull();
            maps.addMap(gm, sessionId, new AddMapCommand("Cellar"));

            maps.removeMap(gm, sessionId, mapId);

            assertThat(approaches.cameFrom(pc, doorway)).isNull();
        }

        @Test
        void whereATokenInTheDoorwayCameFromGoesWithItsCampaign() {
            openDoor();
            dropped(player, 210, 105);
            BoardPoint doorway = new BoardPoint(210, 105);
            assertThat(approaches.cameFrom(pc, doorway)).isNotNull();

            sessions.deleteCampaign(sessionId);

            assertThat(approaches.cameFrom(pc, doorway)).isNull();
        }

        @Test
        void aPcThatCameFromTheLeftCannotGoThroughTheClosedDoor_butStepsBackToTheLeft() {
            UUID door = openDoor();
            assertThat(dropped(player, 210, 105)).extracting(TokenDto::x).isEqualTo(210.0);
            close(door);

            // It stays in the doorway rather than going through: a move is never refused.
            assertThat(dropped(player, 280, 105)).extracting(TokenDto::x, TokenDto::y).containsExactly(210.0, 105.0);
            assertThat(dropped(player, 140, 105)).extracting(TokenDto::x, TokenDto::y).containsExactly(140.0, 105.0);
            assertThat(dropped(player, 385, 105)).extracting(TokenDto::x).isEqualTo(175.0);
        }

        @Test
        void aPcThatCameFromTheRightCannotGoThroughTheClosedDoor_butStepsBackToTheRight() {
            UUID door = openDoor();
            dropped(gm, 315, 105);
            assertThat(dropped(player, 210, 105)).extracting(TokenDto::x).isEqualTo(210.0);
            close(door);

            assertThat(dropped(player, 140, 105)).extracting(TokenDto::x, TokenDto::y).containsExactly(210.0, 105.0);
            assertThat(dropped(player, 280, 105)).extracting(TokenDto::x, TokenDto::y).containsExactly(280.0, 105.0);
        }

        @Test
        void aPcThatWentAlongTheDoorwayStillLeavesOnlyToTheSideItCameFrom() {
            UUID door = openDoor(210);
            dropped(player, 210, 105);
            assertThat(dropped(player, 210, 175)).extracting(TokenDto::y).isEqualTo(175.0);
            close(door);

            assertThat(dropped(player, 280, 175)).extracting(TokenDto::x).isEqualTo(210.0);
            assertThat(dropped(player, 140, 175)).extracting(TokenDto::x).isEqualTo(140.0);
        }

        @Test
        void onceTheDoorIsOpenedAgain_thePcGoesEitherWay() {
            UUID door = openDoor();
            dropped(player, 210, 105);
            close(door);
            assertThat(dropped(player, 280, 105)).extracting(TokenDto::x).isEqualTo(210.0);

            wallCommands.toggleDoor(gm, sessionId, mapId, new WallIdCommand(door));

            assertThat(dropped(player, 280, 105)).extracting(TokenDto::x).isEqualTo(280.0);
        }

        @Test
        void aPcTheGmPutOnAWallLeavesItOnlyToTheSideTheGmBroughtItFrom() {
            maps.setTokenSnap(gm, sessionId, mapId, new MapTokenSnapCommand(TokenSnap.HALF));
            wallAt210(WallKind.WALL);
            assertThat(dropped(gm, 210, 105)).extracting(TokenDto::x).isEqualTo(210.0);

            assertThat(dropped(player, 280, 105)).extracting(TokenDto::x).isEqualTo(210.0);
            assertThat(dropped(player, 210, 385)).extracting(TokenDto::y).isEqualTo(385.0);
            assertThat(dropped(player, 140, 385)).extracting(TokenDto::x).isEqualTo(140.0);
        }

        @Test
        void aPcPutOnAWallWithoutAMove_mayLeaveItToNeitherSide_untilTheGmMovesIt() {
            maps.setTokenSnap(gm, sessionId, mapId, new MapTokenSnapCommand(TokenSnap.HALF));
            wallAt210(WallKind.WALL);
            // Added on the wall's line, as after a restart nothing tells where it came from.
            pc = tokenCommands.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.PC, "Scout", null, 210, 105,
                    "#00ff00", player.participantId(), null)).token().id();

            assertThat(dropped(player, 280, 105)).extracting(TokenDto::x).isEqualTo(210.0);
            assertThat(dropped(player, 140, 105)).extracting(TokenDto::x).isEqualTo(210.0);
            dropped(gm, 140, 105);
            assertThat(dropped(player, 70, 105)).extracting(TokenDto::x).isEqualTo(70.0);
        }

        @Test
        void theGmStillDragsThePcThroughTheClosedDoor() {
            UUID door = openDoor();
            dropped(player, 210, 105);
            close(door);

            assertThat(dropped(gm, 280, 105)).extracting(TokenDto::x).isEqualTo(280.0);
        }
    }

    /** A player's moves stopped by walls are paced (see {@code WallStopPace}); the GM's, and turns, are not. */
    @Nested
    class Pace {

        @Test
        void aStreamOfDropsIsRefused_andTheTokenStaysWhereTheLastOneThatWentThroughPutIt() {
            wallAt210(WallKind.WALL);
            double last = 105;
            ResponseStatusException refusal = null;
            for (int i = 0; i < 500 && refusal == null; i++) {
                double x = i % 2 == 0 ? 35 : 105;
                try {
                    last = dropped(player, x, 105).x();
                } catch (ResponseStatusException e) {
                    refusal = e;
                }
            }

            assertThat(refusal).isNotNull();
            assertThat(refusal.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
            assertThat(mapOf(gm).tokens()).filteredOn(t -> t.id().equals(pc)).singleElement()
                    .extracting(TokenDto::x).isEqualTo(last);
        }

        @Test
        void aBurstOfDropsGoesThrough() {
            wallAt210(WallKind.WALL);

            for (int i = 0; i < 20; i++) {
                assertThat(dropped(player, i % 2 == 0 ? 35 : 105, 105).x()).isEqualTo(i % 2 == 0 ? 35.0 : 105.0);
            }
        }

        @Test
        void theGmsDropsAndThePlayersTurnsAreNotPaced() {
            wallAt210(WallKind.WALL);

            for (int i = 0; i < 100; i++) {
                dropped(gm, i % 2 == 0 ? 35 : 105, 105);
            }
            for (int i = 0; i < 100; i++) {
                tokenCommands.moveToken(player, sessionId, mapId, new MoveTokenCommand(pc, 105, 105, i * 3.0, true,
                        null));
            }
        }
    }

    @Nested
    class Waypoints {

        /** A wall from the top of the board down to y = 280, the bottom of the fourth row. */
        private void shortWall() {
            wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(210, 0, 210, 280, WallKind.WALL));
        }

        private BoardEvent move(ParticipantPrincipal who, double x, double y, boolean done, BoardPoint... waypoints) {
            return tokenCommands.moveToken(who, sessionId, mapId,
                    new MoveTokenCommand(pc, x, y, null, done, List.of(waypoints)));
        }

        @Test
        void aPlayersTokenGoesRoundAWallByWaypoints_whereStraightOnItStops() {
            shortWall();

            assertThat(move(player, 385, 105, true, new BoardPoint(105, 385), new BoardPoint(385, 385)).token())
                    .extracting(TokenDto::x, TokenDto::y).containsExactly(385.0, 105.0);
            assertThat(dropped(player, 105, 105)).extracting(TokenDto::x).isEqualTo(245.0);
        }

        @Test
        void aWayRoundAKnownWallStopsBeforeOneThePlayerHasNotSeen() {
            // The player goes round the short wall below, as their client works the way out from the walls they know;
            // a wall on that way is one they have not seen.
            tokenCommands.setVision(gm, sessionId, mapId, Dtos.setVision(pc, 1));
            maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, false));
            shortWall();
            UUID unseen = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(0, 350, 700, 350, WallKind.WALL))
                    .getFirst().wall().id();
            assertThat(mapOf(player).walls()).noneMatch(w -> w.id().equals(unseen));

            assertThat(move(player, 385, 105, true, new BoardPoint(105, 385), new BoardPoint(385, 385)).token())
                    .extracting(TokenDto::x, TokenDto::y).containsExactly(105.0, 315.0);
        }

        @Test
        void aWaypointPastAWallStopsTheTokenAtTheWall_onTheLegThatMeetsIt() {
            wallAt210(WallKind.WALL);

            assertThat(move(player, 385, 385, true, new BoardPoint(385, 105)).token())
                    .extracting(TokenDto::x, TokenDto::y).containsExactly(175.0, 105.0);
        }

        @Test
        void eachWaypointLandsAsTheTokenWould() {
            shortWall();

            // Straight from (105, 280) to (385, 280) would touch the wall's end; landed in the middle of their squares,
            // the waypoints are at y = 315, and that leg passes under it.
            assertThat(move(player, 385, 105, true, new BoardPoint(105, 280), new BoardPoint(385, 280)).token())
                    .extracting(TokenDto::x).isEqualTo(385.0);
        }

        @Test
        void theGmsWaypointsChangeNothingWhereTheTokenLands() {
            wallAt210(WallKind.WALL);

            assertThat(move(gm, 385, 385, true, new BoardPoint(385, 105)).token())
                    .extracting(TokenDto::x, TokenDto::y).containsExactly(385.0, 385.0);
        }

        @Test
        void aStepOfAPlayersDragSaysItsWaypoints_theGmsKeepsThemToItself() {
            BoardEvent players = move(player, 300, 300, false, new BoardPoint(105, 300));
            BoardEvent gms = move(gm, 310, 300, false, new BoardPoint(105, 300));
            BoardEvent drop = move(player, 385, 385, true, new BoardPoint(105, 385));

            assertThat(players.waypoints()).containsExactly(new BoardPoint(105, 300));
            assertThat(gms.waypoints()).isNull();
            assertThat(drop.waypoints()).isNull();
            assertThat(move(player, 300, 300, false).waypoints()).isNull();
        }

        @Test
        void aMoveAsTheBrowserSendsItReadsItsWaypoints_andOneWithoutThemGoesStraight() {
            String json = "{\"tokenId\":\"" + pc + "\",\"x\":385,\"y\":105,\"rotation\":0,\"done\":true,"
                    + "\"waypoints\":[{\"x\":105,\"y\":385},{\"x\":385,\"y\":385}]}";

            MoveTokenCommand read = json(json);

            assertThat(read.waypoints()).containsExactly(new BoardPoint(105, 385), new BoardPoint(385, 385));
            assertThat(json("{\"tokenId\":\"" + pc + "\",\"x\":1,\"y\":2,\"done\":false}").waypoints()).isNull();
        }

        private MoveTokenCommand json(String text) {
            return jsonMapper.readValue(text, MoveTokenCommand.class);
        }

        @Test
        void tooManyWaypoints_orOneOutOfRange_isRefused() {
            BoardPoint[] many = new BoardPoint[33];
            java.util.Arrays.fill(many, new BoardPoint(105, 105));
            refused(() -> move(player, 105, 105, true, many), HttpStatus.BAD_REQUEST, "at most 32 waypoints");
            refused(() -> move(player, 105, 105, true, new BoardPoint(105, 1e9)), HttpStatus.BAD_REQUEST,
                    "Coordinate out of range");
            refused(() -> tokenCommands.moveToken(player, sessionId, mapId,
                            new MoveTokenCommand(pc, 105, 105, null, true, java.util.Arrays.asList((BoardPoint) null))),
                    HttpStatus.BAD_REQUEST, "Waypoint is required");
        }
    }
}
