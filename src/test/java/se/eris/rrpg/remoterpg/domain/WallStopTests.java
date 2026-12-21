package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import se.eris.rrpg.remoterpg.fog.Segment;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.domain.BoardGrid.SQUARE;

/**
 * Where a token dragged across walls stops: at the last spot it may land on before the first wall on its straight way,
 * never past it, and never refused.
 */
class WallStopTests {

    /** A wall down the board at x = 210, the right edge of the third column of squares. */
    private static final List<Segment> WALL = List.of(new Segment(210, 0, 210, 700));

    private static BoardPoint stop(TokenSnap snap, double size, double fromX, double fromY, double toX, double toY,
                                   List<Segment> walls) {
        BoardPoint to = snap.snap(GridShape.SQUARES, toX, toY, size);
        return WallStop.stop(GridShape.SQUARES, snap, size, new BoardPoint(fromX, fromY), to, walls);
    }

    @Nested
    class Squares {

        @Test
        void withNoWallInTheWay_theTokenLandsWhereItWasLetGo() {
            assertThat(stop(TokenSnap.GRID, 1, 105, 105, 175, 385, WALL)).isEqualTo(new BoardPoint(175, 385));
            assertThat(stop(TokenSnap.GRID, 1, 105, 105, 385, 105, List.of())).isEqualTo(new BoardPoint(385, 105));
        }

        @ParameterizedTest(name = "{0}")
        @CsvSource({
                "GRID, 175",  // the middle of the last square before the wall
                "HALF, 175",  // the edge's midpoint on the wall is not before it
                "FREE, 175",  // its radius short of the wall
        })
        void aWallInTheWayStopsTheTokenJustBeforeIt(TokenSnap snap, double x) {
            assertThat(stop(snap, 1, 105, 105, 385, 105, WALL)).isEqualTo(new BoardPoint(x, 105));
        }

        @Test
        void aTokenNextToTheWallStaysWhereItIs() {
            assertThat(stop(TokenSnap.GRID, 1, 175, 105, 385, 105, WALL)).isEqualTo(new BoardPoint(175, 105));
            assertThat(stop(TokenSnap.FREE, 1, 190, 105, 385, 105, WALL)).isEqualTo(new BoardPoint(190, 105));
        }

        @Test
        void aBigTokenStopsItsRadiusShortWhereTokensGoAnywhere_andOnItsOwnSpotsOnTheGrid() {
            assertThat(stop(TokenSnap.FREE, 2, 70, 105, 385, 105, WALL)).isEqualTo(new BoardPoint(140, 105));
            // A token two squares across sits on the corners of the grid.
            assertThat(stop(TokenSnap.GRID, 2, 70, 140, 420, 140, WALL)).isEqualTo(new BoardPoint(140, 140));
        }

        @Test
        void slantingAcross_itStopsOnTheLastSpotItReachesWithoutCrossing() {
            BoardPoint at = stop(TokenSnap.GRID, 1, 105, 105, 385, 245, WALL);

            assertThat(at.x()).isLessThan(210);
            assertThat(WallStop.firstHit(new BoardPoint(105, 105), at, WALL)).isNegative();
        }

        @Test
        void theCornerTwoWallsShareLetsNothingThrough() {
            List<Segment> corner = List.of(new Segment(210, 0, 210, 210), new Segment(210, 210, 420, 210));

            assertThat(stop(TokenSnap.GRID, 1, 105, 105, 315, 315, corner)).isEqualTo(new BoardPoint(175, 175));
        }

        @Test
        void aTokenOnAWallLineMayLeaveItEitherWay() {
            assertThat(stop(TokenSnap.HALF, 1, 210, 105, 385, 105, WALL)).isEqualTo(new BoardPoint(385, 105));
            assertThat(stop(TokenSnap.HALF, 1, 210, 105, 35, 105, WALL)).isEqualTo(new BoardPoint(35, 105));
        }

        @Test
        void alongAWallsLine_itMeetsNoWall() {
            assertThat(stop(TokenSnap.HALF, 1, 210, 35, 210, 385, WALL)).isEqualTo(new BoardPoint(210, 385));
        }

        @Test
        void aTokenStoppedAHairFromAWall_stillCannotCrossIt_howeverLongTheWay() {
            List<Segment> long_ = List.of(new Segment(-100_000, 0, 100_000, 0));
            BoardPoint hair = new BoardPoint(49_930, 8.66e-6);

            BoardPoint at = WallStop.stop(GridShape.SQUARES, TokenSnap.FREE, 1, hair, new BoardPoint(49_930, -20_000),
                    long_);

            assertThat(at).isEqualTo(hair);
            assertThat(WallStop.firstHit(hair, new BoardPoint(49_930, -20_000), long_)).isPositive();
        }

        @Test
        void aShallowWayStopsItOnItsOwnSideOfTheWall() {
            List<Segment> long_ = List.of(new Segment(-100_000, 0, 100_000, 0));

            BoardPoint at = WallStop.stop(GridShape.SQUARES, TokenSnap.FREE, 1, new BoardPoint(-99_000, 35),
                    new BoardPoint(99_000, -35), long_);

            assertThat(at.y()).isPositive();
        }

        @Test
        void theNearestOfSeveralWallsStopsIt() {
            List<Segment> two = List.of(new Segment(420, 0, 420, 700), new Segment(210, 0, 210, 700));

            assertThat(stop(TokenSnap.GRID, 1, 105, 105, 595, 105, two)).isEqualTo(new BoardPoint(175, 105));
        }
    }

    @Test
    void onHexes_itStopsInTheMiddleOfAHexBeforeTheWall() {
        BoardPoint from = Hexes.spot(GridShape.HEX_POINTY, 105, 105, 1);
        BoardPoint to = Hexes.spot(GridShape.HEX_POINTY, 420, 105, 1);

        BoardPoint at = WallStop.stop(GridShape.HEX_POINTY, TokenSnap.GRID, 1, from, to, WALL);

        assertThat(at.x()).isLessThan(210);
        assertThat(at).isEqualTo(Hexes.spot(GridShape.HEX_POINTY, at.x(), at.y(), 1));
    }

    @Test
    void aNewMapHasWallsStopTokens_aMapSavedBeforeTheOptionLetsThemThrough() {
        GameMap made = new GameMap(UUID.randomUUID(), "Cave", 0, false);
        GameMap saved = new GameMap();
        MapRules.DEFAULT.applyTo(saved);

        assertThat(made.isWallsStopTokens()).isTrue();
        assertThat(MapRules.of(made).wallsStopTokens()).isTrue();
        assertThat(saved.isWallsStopTokens()).isFalse();
    }

    @Nested
    class WhatStops {

        private static Wall wall(WallKind kind, boolean open, boolean revealed) {
            Wall wall = new Wall(UUID.randomUUID(), UUID.randomUUID(), 0, 0, 70, 0, kind);
            wall.setDoorOpen(open);
            wall.setRevealed(revealed);
            return wall;
        }

        @ParameterizedTest(name = "{0} open {1} revealed {2}: {3}")
        @CsvSource({
                "WALL, false, false, true",
                "DOOR, false, false, true",
                "DOOR, true, false, false",
                "WINDOW, false, false, true",
                "WINDOW, true, false, true",       // climbing through is the GM's to allow
                "SECRET_DOOR, false, false, true", // not found: a wall
                "SECRET_DOOR, true, true, false",  // found and opened: a door
                "SECRET_DOOR, false, true, true",
        })
        void wallsClosedDoorsSecretDoorsAndWindowsStopTokens_openDoorsLetThemThrough(WallKind kind, boolean open,
                                                                                      boolean revealed,
                                                                                      boolean stops) {
            assertThat(WallStop.blocks(wall(kind, open, revealed))).isEqualTo(stops);
        }

        @Test
        void onlyTheWallsThatStopAreKept() {
            Wall open = wall(WallKind.DOOR, true, false);
            Wall closed = wall(WallKind.DOOR, false, false);

            assertThat(WallStop.stopping(List.of(open, closed))).containsExactly(closed.segment());
        }
    }

    @Nested
    class AlongWaypoints {

        /** A wall from the top of the board down to y = 280, the bottom of the fourth row. */
        private static final List<Segment> SHORT_WALL = List.of(new Segment(210, 0, 210, 280));

        private static BoardPoint along(double fromX, double fromY, List<Segment> walls, double... path) {
            List<BoardPoint> points = new java.util.ArrayList<>();
            for (int i = 0; i < path.length; i += 2) {
                points.add(new BoardPoint(path[i], path[i + 1]));
            }
            return WallStop.stopAlong(GridShape.SQUARES, TokenSnap.GRID, 1, new BoardPoint(fromX, fromY), points,
                    walls);
        }

        @Test
        void aWayRoundTheEndOfAWallGetsPastIt_whereStraightOnStops() {
            assertThat(along(105, 105, SHORT_WALL, 105, 385, 385, 385, 385, 105)).isEqualTo(new BoardPoint(385, 105));
            assertThat(along(105, 105, SHORT_WALL, 385, 105)).isEqualTo(new BoardPoint(175, 105));
        }

        @Test
        void theFirstLegAWallStopsEndsTheWay() {
            assertThat(along(105, 105, WALL, 105, 385, 385, 385, 385, 105)).isEqualTo(new BoardPoint(175, 385));
        }

        @Test
        void eachLegStartsWhereTheOneBeforeEnded() {
            // From (385, 105), past the wall, the last leg goes on to the right without meeting it.
            assertThat(along(105, 105, SHORT_WALL, 105, 385, 385, 385, 385, 105, 595, 105))
                    .isEqualTo(new BoardPoint(595, 105));
        }

        @Test
        void noWayLeavesTheTokenWhereItIs() {
            assertThat(along(105, 105, WALL)).isEqualTo(new BoardPoint(105, 105));
        }
    }

    @Test
    void theStopTriesOnlyAFewSpotsBackFromTheWall_thenTheTokenStaysWhereItWas() {
        // A way just off the diagonal between two walls a hair either side of it, which no square's middle near it
        // lies between, and a wall across its end: every spot tried crosses one of the two.
        double fx = -99_925;
        double fy = -99_925;
        double tx = fx + 2855 * SQUARE;
        double ty = fy + 2854 * SQUARE;
        List<Segment> walls = List.of(new Segment(fx, fy + 0.01, tx, ty + 0.01), new Segment(fx, fy - 0.01, tx, ty - 0.01),
                new Segment(tx - 140, ty - 1000, tx - 140, 99_990));
        int[] looks = {0};
        List<Segment> counted = new java.util.AbstractList<>() {
            @Override
            public Segment get(int index) {
                return walls.get(index);
            }

            @Override
            public int size() {
                return walls.size();
            }

            @Override
            public java.util.Iterator<Segment> iterator() {
                looks[0]++;
                return walls.iterator();
            }
        };

        BoardPoint at = WallStop.stop(GridShape.SQUARES, TokenSnap.GRID, 1, new BoardPoint(fx, fy),
                new BoardPoint(tx, ty), counted);

        assertThat(at).isEqualTo(new BoardPoint(fx, fy));
        assertThat(looks[0]).isLessThanOrEqualTo(WallStop.MAX_TRIES + 1);
    }
}
