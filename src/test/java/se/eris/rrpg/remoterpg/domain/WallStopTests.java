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
            assertThat(WallStop.firstHit(new BoardPoint(105, 105), at, WALL, null)).isNegative();
        }

        @Test
        void theCornerTwoWallsShareLetsNothingThrough() {
            List<Segment> corner = List.of(new Segment(210, 0, 210, 210), new Segment(210, 210, 420, 210));

            assertThat(stop(TokenSnap.GRID, 1, 105, 105, 315, 315, corner)).isEqualTo(new BoardPoint(175, 175));
        }

        @ParameterizedTest(name = "came from x = {0}")
        @CsvSource({"35", "140"})
        void aTokenOnAWallLineCameFromTheLeft_leavesItToTheLeftOnly(double cameFromX) {
            BoardPoint left = new BoardPoint(cameFromX, 105);

            assertThat(stopFromWall(TokenSnap.HALF, 35, 105, left)).isEqualTo(new BoardPoint(35, 105));
            assertThat(stopFromWall(TokenSnap.HALF, 385, 105, left)).isEqualTo(new BoardPoint(210, 105));
            assertThat(stopFromWall(TokenSnap.FREE, 385, 105, left)).isEqualTo(new BoardPoint(210, 105));
        }

        @Test
        void aTokenOnAWallLineCameFromTheRight_leavesItToTheRightOnly() {
            BoardPoint right = new BoardPoint(315, 140);

            assertThat(stopFromWall(TokenSnap.HALF, 385, 105, right)).isEqualTo(new BoardPoint(385, 105));
            assertThat(stopFromWall(TokenSnap.HALF, 35, 105, right)).isEqualTo(new BoardPoint(210, 105));
            assertThat(stopFromWall(TokenSnap.GRID, 35, 105, right)).isEqualTo(new BoardPoint(210, 105));
        }

        @ParameterizedTest(name = "came from {0}, {1}")
        @CsvSource({
                "NaN, NaN",    // not known
                "210, 385",    // from the wall's line too
                "210.0005, 0", // a hair from it, which counts as on it
        })
        void aTokenOnAWallLineThatCameFromNoKnownSide_leavesItToNeitherSide(double x, double y) {
            BoardPoint cameFrom = Double.isNaN(x) ? null : new BoardPoint(x, y);

            assertThat(stopFromWall(TokenSnap.HALF, 385, 105, cameFrom)).isEqualTo(new BoardPoint(210, 105));
            assertThat(stopFromWall(TokenSnap.HALF, 35, 105, cameFrom)).isEqualTo(new BoardPoint(210, 105));
            assertThat(stopFromWall(TokenSnap.HALF, 210, 385, cameFrom)).isEqualTo(new BoardPoint(210, 385));
        }

        @Test
        void aTokenOnAWallLineCannotLeaveToTheFarSideBySteppingAHairAcrossFirst() {
            BoardPoint left = new BoardPoint(35, 105);
            BoardPoint hair = new BoardPoint(210.0009, 105);
            BoardPoint onTheWall = new BoardPoint(210, 105);

            assertThat(WallStop.firstHit(onTheWall, hair, WALL, left)).isNegative();
            // Still on the wall, where it came from stays as it was: the far side is still the far side.
            assertThat(WallStop.cameFrom(left, onTheWall, hair, WALL)).isEqualTo(left);
            assertThat(WallStop.firstHit(hair, new BoardPoint(385, 105), WALL, left)).isZero();
            assertThat(WallStop.firstHit(onTheWall, new BoardPoint(210.0015, 105), WALL, left)).isZero();
        }

        @Test
        void aTokenAtTheEndOfAWallCameFromOneSide_goesRoundItToTheOtherNeither() {
            List<Segment> shortWall = List.of(new Segment(210, 0, 210, 70));

            assertThat(WallStop.firstHit(new BoardPoint(210, 70), new BoardPoint(280, 140), shortWall,
                    new BoardPoint(140, 70))).isZero();
            assertThat(WallStop.firstHit(new BoardPoint(210, 70), new BoardPoint(140, 140), shortWall,
                    new BoardPoint(140, 70))).isNegative();
        }

        /** Where a token on the wall at (210, 105), come there from {@code cameFrom}, stops dropped at (x, y). */
        private static BoardPoint stopFromWall(TokenSnap snap, double x, double y, BoardPoint cameFrom) {
            BoardPoint to = snap.snap(GridShape.SQUARES, x, y, 1);
            return WallStop.stop(GridShape.SQUARES, snap, 1, new BoardPoint(210, 105), to, WALL,
                    java.util.function.UnaryOperator.identity(), cameFrom);
        }

        @Test
        void alongAWallsLine_itMeetsNoWall() {
            assertThat(stop(TokenSnap.HALF, 1, 210, 35, 210, 385, WALL)).isEqualTo(new BoardPoint(210, 385));
        }

        @Test
        void aWayEndingAHairFromAWallMeetsIt_aTokenAlreadyOnOneLeavesItOnlyToTheSideItCameFrom() {
            List<Segment> long_ = List.of(new Segment(-100_000, 0, 100_000, 0));
            BoardPoint hair = new BoardPoint(49_930, 8.66e-6);
            BoardPoint above = new BoardPoint(49_930, 30);

            assertThat(WallStop.firstHit(above, hair, long_, null)).isEqualTo(1.0);
            assertThat(WallStop.firstHit(hair, new BoardPoint(49_930, 20_000), long_, above)).isNegative();
            assertThat(WallStop.firstHit(hair, new BoardPoint(49_930, -20_000), long_, above)).isZero();
            assertThat(WallStop.stop(GridShape.SQUARES, TokenSnap.FREE, 1, new BoardPoint(49_930, 0.0124),
                    new BoardPoint(99_965, -0.0124), long_)).isEqualTo(new BoardPoint(49_930, 0.0124));
        }

        @Test
        void aWaySlidingAlongAWallIntoACornerMeetsIt() {
            BoardPoint outside = new BoardPoint(333.1391729551742, 111.04639098505807);
            BoardPoint onTheWall = new BoardPoint(212.53807264870187, 70.84602421623396);

            assertThat(WallStop.firstHit(outside, onTheWall, ROOM, null)).isPositive();
            assertThat(WallStop.firstHit(new BoardPoint(374.92, 128.04),
                    new BoardPoint(299.99999999999994, 99.99999999999997), ROOM, null)).isPositive();
        }

        @Test
        void eachSpotTriedIsKeptOnTheBoardBeforeItIsChecked() {
            // Spots kept beyond the wall: none will do, so the token stays.
            BoardPoint at = WallStop.stop(GridShape.SQUARES, TokenSnap.GRID, 1, new BoardPoint(105, 105),
                    new BoardPoint(385, 105), WALL, p -> new BoardPoint(245, p.y()), null);

            assertThat(at).isEqualTo(new BoardPoint(105, 105));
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

    /** A closed room of four slanting walls with shared corners. */
    private static final List<Segment> ROOM = List.of(new Segment(0, 0, 300, 100), new Segment(300, 100, 200, 400),
            new Segment(200, 400, -100, 300), new Segment(-100, 300, 0, 0));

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

    @Test
    void noRoomOfSlantingWallsLetsATokenInBySlidingAlongAWallIntoItsCorner() {
        java.util.Random random = new java.util.Random(143);
        for (int room = 0; room < 1000; room++) {
            // Four corners round a middle, each rounded to 0.01 as walls are stored, going round one way.
            double[][] corners = new double[4][];
            for (int c = 0; c < 4; c++) {
                double angle = (c + random.nextDouble() * 0.6) * Math.PI / 2;
                double radius = 150 + random.nextDouble() * 200;
                corners[c] = new double[] {Math.round(Math.cos(angle) * radius * 100) / 100.0,
                        Math.round(Math.sin(angle) * radius * 100) / 100.0};
            }
            List<Segment> walls = new java.util.ArrayList<>();
            for (int c = 0; c < 4; c++) {
                double[] a = corners[c];
                double[] b = corners[(c + 1) % 4];
                walls.add(new Segment(a[0], a[1], b[0], b[1]));
            }
            for (int c = 0; c < 4; c++) {
                double[] a = corners[c];
                double[] b = corners[(c + 1) % 4];
                double wx = b[0] - a[0];
                double wy = b[1] - a[1];
                // From outside, onto the wall's line beyond its corner, along it onto the wall, then to the middle.
                double u = random.nextDouble();
                BoardPoint at = new BoardPoint(b[0] + wx * 0.2 + wy * 0.3, b[1] + wy * 0.2 - wx * 0.3);
                for (BoardPoint next : List.of(new BoardPoint(b[0] + wx * 0.1, b[1] + wy * 0.1),
                        new BoardPoint(a[0] + wx * u, a[1] + wy * u), new BoardPoint(0, 0))) {
                    at = WallStop.stopAlong(GridShape.SQUARES, TokenSnap.FREE, 0.5, at, List.of(next), walls);
                }
                assertThat(inside(corners, at)).as("room %d corner %d at %s", room, c, at).isFalse();
            }
        }
    }

    /** Whether the point is on the inner side of every wall of the room, its corners going round one way. */
    private static boolean inside(double[][] corners, BoardPoint at) {
        for (int w = 0; w < corners.length; w++) {
            double[] p = corners[w];
            double[] q = corners[(w + 1) % corners.length];
            if ((q[0] - p[0]) * (at.y() - p[1]) - (q[1] - p[1]) * (at.x() - p[0]) <= 0) {
                return false;
            }
        }
        return true;
    }

    @Nested
    class CameFrom {

        private static final BoardPoint LEFT = new BoardPoint(105, 105);
        private static final BoardPoint ON_THE_WALL = new BoardPoint(210, 105);

        @Test
        void aTokenThatComesToRestOnNoWall_hasNoSideToRemember() {
            assertThat(WallStop.cameFrom(LEFT, ON_THE_WALL, new BoardPoint(385, 105), WALL)).isNull();
            assertThat(WallStop.cameFrom(null, LEFT, new BoardPoint(175, 105), WALL)).isNull();
        }

        @Test
        void aTokenThatComesOntoAWall_cameFromWhereItWas() {
            assertThat(WallStop.cameFrom(null, LEFT, ON_THE_WALL, WALL)).isEqualTo(LEFT);
            assertThat(WallStop.cameFrom(new BoardPoint(0, 0), LEFT, new BoardPoint(210.0009, 105), WALL))
                    .isEqualTo(LEFT);
        }

        @Test
        void aTokenThatGoesAlongTheWall_orTurnsOnIt_stillCameFromWhereItCameFromBefore() {
            assertThat(WallStop.cameFrom(LEFT, ON_THE_WALL, new BoardPoint(210, 385), WALL)).isEqualTo(LEFT);
            assertThat(WallStop.cameFrom(LEFT, ON_THE_WALL, ON_THE_WALL, WALL)).isEqualTo(LEFT);
            assertThat(WallStop.cameFrom(null, ON_THE_WALL, new BoardPoint(210, 385), WALL)).isNull();
        }

        @Test
        void aTokenThatGoesAlongOneWallOntoAnother_cameFromWhereItLeftTheFirst() {
            List<Segment> corner = List.of(new Segment(210, 0, 210, 210), new Segment(210, 210, 420, 210));

            // At the corner it is on both: it came from the first, which is the side it is on for the second.
            assertThat(WallStop.cameFrom(LEFT, ON_THE_WALL, new BoardPoint(210, 210), corner))
                    .isEqualTo(ON_THE_WALL);
        }
    }

    /**
     * The walls far from a way are passed over before the sums: a reference that works out every wall, with the same
     * rules, meets the same walls at the same spots, over many ways and walls put where passing over them could go
     * wrong (a hair either side of the bounds, on the way's line, through its ends, near its box), but for the few
     * meetings the rounding made up with walls truly apart from the way, which are lost.
     */
    @Test
    void passingOverTheWallsFarFromAWay_meetsTheSameWallsAsWorkingOutEvery() {
        java.util.Random random = new java.util.Random(8);
        double[] offsets = {0, 5e-4, 9.99e-4, 1e-3, 1.0001e-3, 1.5e-3, 1.999e-3, 2e-3, 2.001e-3, 3e-3, 0.01, 1, 35};
        double[] scales = {100, 10_000, 100_000};
        int checked = 0;
        int madeUp = 0;
        for (int c = 0; c < 300_000; c++) {
            double scale = scales[random.nextInt(scales.length)];
            BoardPoint from = randomPoint(random, scale);
            BoardPoint to = switch (random.nextInt(4)) {
                case 0 -> new BoardPoint(from.x() + (random.nextDouble() - 0.5) * 0.01,
                        from.y() + (random.nextDouble() - 0.5) * 0.01);
                case 1 -> new BoardPoint(from.x() + 70 * (random.nextInt(9) - 4), from.y() + 70 * (random.nextInt(9) - 4));
                default -> randomPoint(random, scale);
            };
            double dx = to.x() - from.x();
            double dy = to.y() - from.y();
            double length = Math.hypot(dx, dy);
            if (length == 0) {
                continue;
            }
            double nx = -dy / length;
            double ny = dx / length;
            double sign = random.nextBoolean() ? 1 : -1;
            double d1 = sign * offsets[random.nextInt(offsets.length)];
            double d2 = (random.nextInt(4) == 0 ? -sign : sign) * offsets[random.nextInt(offsets.length)];
            double u1 = random.nextDouble() * 1.4 - 0.2;
            double u2 = random.nextDouble() * 1.4 - 0.2;
            Segment wall = switch (random.nextInt(6)) {
                // Anywhere, rounded as walls are stored.
                case 0 -> {
                    BoardPoint a = randomPoint(random, scale);
                    BoardPoint b = randomPoint(random, scale);
                    yield new Segment(Math.round(a.x() * 100) / 100.0, Math.round(a.y() * 100) / 100.0,
                            Math.round(b.x() * 100) / 100.0, Math.round(b.y() * 100) / 100.0);
                }
                // One end a hair off the way, the other anywhere.
                case 1 -> {
                    BoardPoint b = randomPoint(random, scale);
                    yield new Segment(from.x() + dx * u1 + nx * d1, from.y() + dy * u1 + ny * d1, b.x(), b.y());
                }
                // Both ends a hair off the way's line, on one side or across it.
                case 2 -> new Segment(from.x() + dx * u1 + nx * d1, from.y() + dy * u1 + ny * d1,
                        from.x() + dx * u2 + nx * d2, from.y() + dy * u2 + ny * d2);
                // Through the way's start or end, a hair aside: the token on the wall, or ending on it.
                case 3 -> {
                    BoardPoint end = random.nextBoolean() ? from : to;
                    double angle = random.nextDouble() * 2 * Math.PI;
                    double reach = 1 + random.nextDouble() * scale;
                    double shift = sign * offsets[random.nextInt(offsets.length)];
                    double cx = end.x() + nx * shift;
                    double cy = end.y() + ny * shift;
                    double t = random.nextDouble();
                    yield new Segment(cx - Math.cos(angle) * reach * t, cy - Math.sin(angle) * reach * t,
                            cx + Math.cos(angle) * reach * (1 - t), cy + Math.sin(angle) * reach * (1 - t));
                }
                // Just outside or inside the box round the way, across or along.
                case 4 -> {
                    double edgeX = (random.nextBoolean() ? Math.max(from.x(), to.x()) : Math.min(from.x(), to.x()))
                            + d1;
                    double y = Math.min(from.y(), to.y()) + random.nextDouble() * Math.abs(dy);
                    yield random.nextBoolean() ? new Segment(edgeX, y - 50, edgeX, y + 50)
                            : new Segment(edgeX, y, edgeX + sign * 50, y + 30);
                }
                // On the way's line, beyond its ends or over them.
                default -> new Segment(from.x() + dx * u1 + nx * d1, from.y() + dy * u1 + ny * d1,
                        from.x() + dx * (u1 + u2 - 0.6), from.y() + dy * (u1 + u2 - 0.6));
            };
            BoardPoint cameFrom = switch (random.nextInt(3)) {
                case 0 -> null;
                case 1 -> randomPoint(random, scale);
                default -> new BoardPoint(from.x() - dx * random.nextDouble(), from.y() - dy * random.nextDouble());
            };
            List<Segment> walls = List.of(wall);
            double hit = WallStop.firstHit(from, to, walls, cameFrom);
            double reference = Reference.firstHit(from, to, walls, cameFrom);
            if (hit != reference) {
                // Only a meeting the rounding made up is lost: with a wall on the way's line, past its end, the signs
                // of sums a hair from 0 may say it crosses. Such a wall is truly further than TOUCH from all the way.
                assertThat(hit).as("from %s to %s, wall %s, came from %s", from, to, wall, cameFrom).isEqualTo(-1);
                assertThat(Reference.trulyApart(from, to, wall))
                        .as("from %s to %s, wall %s: met at %s, a wall that is not far from the way", from, to, wall,
                                reference).isTrue();
                madeUp++;
            }
            checked++;
        }
        assertThat(checked).isGreaterThan(250_000);
        assertThat(madeUp).isLessThan(checked / 1000);
    }

    private static BoardPoint randomPoint(java.util.Random random, double scale) {
        return new BoardPoint((random.nextDouble() * 2 - 1) * scale, (random.nextDouble() * 2 - 1) * scale);
    }

    /** {@link WallStop#firstHit} as it works out every wall, none passed over: what the test above holds it to. */
    private static final class Reference {

        static double firstHit(BoardPoint from, BoardPoint to, List<Segment> walls, BoardPoint cameFrom) {
            if (to.x() == from.x() && to.y() == from.y()) {
                return -1;
            }
            Segment way = new Segment(from.x(), from.y(), to.x(), to.y());
            double first = -1;
            for (Segment wall : walls) {
                double t = distance(wall, from.x(), from.y()) <= WallStop.TOUCH
                        ? (leavesAcross(wall, to, cameFrom) ? 0 : -1) : meets(way, wall);
                if (t >= 0 && (first < 0 || t < first)) {
                    first = t;
                }
            }
            return first;
        }

        private static boolean leavesAcross(Segment wall, BoardPoint to, BoardPoint cameFrom) {
            double near = WallStop.TOUCH * Math.hypot(wall.x2() - wall.x1(), wall.y2() - wall.y1());
            double toSide = side(wall, to.x(), to.y());
            if (Math.abs(toSide) <= near) {
                return false;
            }
            if (cameFrom == null) {
                return true;
            }
            double cameSide = side(wall, cameFrom.x(), cameFrom.y());
            return Math.abs(cameSide) <= near || (cameSide > 0) != (toSide > 0);
        }

        private static double meets(Segment way, Segment wall) {
            double fromSide = side(wall, way.x1(), way.y1());
            double toSide = side(wall, way.x2(), way.y2());
            double end1 = side(way, wall.x1(), wall.y1());
            double end2 = side(way, wall.x2(), wall.y2());
            if (fromSide != 0 && toSide != 0 && (fromSide > 0) != (toSide > 0) && end1 != 0 && end2 != 0
                    && (end1 > 0) != (end2 > 0)) {
                return fromSide / (fromSide - toSide);
            }
            double t = distance(wall, way.x2(), way.y2()) <= WallStop.TOUCH ? 1 : -1;
            for (double[] end : new double[][] {{wall.x1(), wall.y1()}, {wall.x2(), wall.y2()}}) {
                if (distance(way, end[0], end[1]) <= WallStop.TOUCH) {
                    double at = Math.clamp(projection(way, end[0], end[1]), 0, 1);
                    t = t < 0 ? at : Math.min(t, at);
                }
            }
            return t;
        }

        private static double side(Segment s, double x, double y) {
            return (s.x2() - s.x1()) * (y - s.y1()) - (s.y2() - s.y1()) * (x - s.x1());
        }

        /**
         * Whether the wall is truly more than {@link WallStop#TOUCH} from every spot of the way from {@code from} to
         * {@code to}, by bounds the rounding cannot blur: its box that far from the way's box, or both its ends that far
         * to one side of the way's line.
         */
        static boolean trulyApart(BoardPoint from, BoardPoint to, Segment wall) {
            double touch = WallStop.TOUCH;
            if (Math.max(wall.x1(), wall.x2()) < Math.min(from.x(), to.x()) - touch
                    || Math.min(wall.x1(), wall.x2()) > Math.max(from.x(), to.x()) + touch
                    || Math.max(wall.y1(), wall.y2()) < Math.min(from.y(), to.y()) - touch
                    || Math.min(wall.y1(), wall.y2()) > Math.max(from.y(), to.y()) + touch) {
                return true;
            }
            Segment way = new Segment(from.x(), from.y(), to.x(), to.y());
            double length = Math.hypot(to.x() - from.x(), to.y() - from.y());
            double end1 = side(way, wall.x1(), wall.y1()) / length;
            double end2 = side(way, wall.x2(), wall.y2()) / length;
            return end1 > touch && end2 > touch || end1 < -touch && end2 < -touch;
        }

        private static double projection(Segment s, double x, double y) {
            double sx = s.x2() - s.x1();
            double sy = s.y2() - s.y1();
            double length2 = sx * sx + sy * sy;
            return length2 == 0 ? 0 : ((x - s.x1()) * sx + (y - s.y1()) * sy) / length2;
        }

        private static double distance(Segment s, double x, double y) {
            double t = Math.clamp(projection(s, x, y), 0, 1);
            return Math.hypot(s.x1() + (s.x2() - s.x1()) * t - x, s.y1() + (s.y2() - s.y1()) * t - y);
        }
    }
}
