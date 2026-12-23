package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.ValueSource;
import se.eris.rrpg.remoterpg.fog.Segment;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.function.UnaryOperator;

import static org.assertj.core.api.Assertions.assertThat;

/** Which stairs a token stands on, and where it arrives at the other end. */
class StairsSpotTests {

    private static MapObject stairs(double x, double y, double width, double height) {
        return new MapObject(UUID.randomUUID(), UUID.randomUUID(), "Stairs", null, x, y, width, height, 1);
    }

    /** The walls of a circle round a point, as the generator puts round a spiral's pillar. */
    private static List<Segment> ring(double x, double y, double radius) {
        List<Segment> ring = new ArrayList<>();
        for (int i = 0; i < 16; i++) {
            double a = Math.PI * i / 8;
            double b = Math.PI * (i + 1) / 8;
            ring.add(new Segment(x + radius * Math.cos(a), y + radius * Math.sin(a), x + radius * Math.cos(b),
                    y + radius * Math.sin(b)));
        }
        return ring;
    }

    private static List<Segment> box(double x1, double y1, double x2, double y2) {
        return List.of(new Segment(x1, y1, x2, y1), new Segment(x2, y1, x2, y2), new Segment(x2, y2, x1, y2),
                new Segment(x1, y2, x1, y1));
    }

    private static BoardPoint arrival(MapObject stairs, TokenSnap snap, double size, List<Segment> walls,
                                      StairsSpot.Standing... others) {
        return StairsSpot.arrival(stairs, GridShape.SQUARES, snap, size, walls, List.of(others),
                UnaryOperator.identity());
    }

    @Nested
    class StandingOnThem {

        @ParameterizedTest(name = "a token {2} across at {0}, {1}: {3}")
        @CsvSource({
                "350, 350, 1, true",
                "384, 316, 1, true", // near a corner, its center still on them
                "390, 350, 1, false", // its center beside them, their middle not under it
                "385, 385, 2, true", // a large token on small stairs, its center on their corner
                "420, 350, 2, false",
                "420, 420, 4, true",
        })
        void withItsCenterOnThem_orCoveringTheirMiddle(double x, double y, double size, boolean stands) {
            assertThat(StairsSpot.standsOn(stairs(350, 350, 1, 1), new BoardPoint(x, y), size)).isEqualTo(stands);
        }

        @Test
        void turnedStairsAreWhereTheyAreDrawn() {
            MapObject flight = stairs(350, 350, 1, 3);
            assertThat(StairsSpot.standsOn(flight, new BoardPoint(350, 440), 1)).isTrue();
            assertThat(StairsSpot.standsOn(flight, new BoardPoint(440, 350), 1)).isFalse();

            flight.setRotation(90);

            assertThat(StairsSpot.standsOn(flight, new BoardPoint(350, 440), 1)).isFalse();
            assertThat(StairsSpot.standsOn(flight, new BoardPoint(440, 350), 1)).isTrue();
        }

        @Test
        void aRoundSpiralsCornersAreNotOnIt() {
            MapObject spiral = stairs(350, 350, 3, 3);
            spiral.setRound(true);

            assertThat(StairsSpot.standsOn(spiral, new BoardPoint(440, 440), 1)).isFalse();
            assertThat(StairsSpot.standsOn(spiral, new BoardPoint(440, 350), 1)).isTrue();
        }
    }

    @Nested
    class BehindAWall {

        private boolean within(MapObject stairs, double x, double y, Segment... walls) {
            return StairsSpot.isWithinReach(stairs, new BoardPoint(x, y), List.of(walls), null);
        }

        @ParameterizedTest(name = "a wall at x = {0}: {1}")
        @CsvSource({
                "300, false", // between the token and the stairs
                "315, false", // along the side of the stairs
                "386, true", // on the other side of them
                "200, true", // behind the token
        })
        void aTokenBesideThemHasToGetToThem(double wallX, boolean within) {
            assertThat(within(stairs(350, 350, 1, 1), 250, 350, new Segment(wallX, 0, wallX, 700))).isEqualTo(within);
        }

        @Test
        void soHasATokenOnAPartOfThemThatReachesPastAWall() {
            assertThat(within(stairs(350, 350, 3, 3), 300, 350, new Segment(325, 0, 325, 700))).isFalse();
            assertThat(within(stairs(350, 350, 3, 3), 340, 350, new Segment(325, 0, 325, 700))).isTrue();
        }

        @Test
        void aTokenOnThemGoesRoundTheirOwnWalls() {
            MapObject spiral = stairs(350, 350, 3, 3);
            spiral.setRound(true);
            List<Segment> walls = new ArrayList<>(ring(350, 350, 20));
            walls.add(new Segment(370, 350, 455, 350)); // from the pillar to the rim

            assertThat(StairsSpot.isWithinReach(spiral, new BoardPoint(420, 380), walls, null)).isTrue();
            assertThat(StairsSpot.isWithinReach(spiral, new BoardPoint(420, 320), walls, null)).isTrue();
            assertThat(StairsSpot.isWithinReach(spiral, new BoardPoint(350, 352), walls, null))
                    .as("shut in the pillar").isFalse();
        }

        @Test
        void aTokenADoorWasClosedOnGoesOnlyBackWhereItCameFrom() {
            Segment door = new Segment(315, 300, 315, 400); // along the side of the stairs

            assertThat(StairsSpot.isWithinReach(stairs(350, 350, 1, 1), new BoardPoint(315, 350), List.of(door),
                    new BoardPoint(245, 350))).isFalse();
            assertThat(StairsSpot.isWithinReach(stairs(350, 350, 1, 1), new BoardPoint(315, 350), List.of(door),
                    new BoardPoint(350, 350))).isTrue();
            assertThat(StairsSpot.isWithinReach(stairs(350, 350, 1, 1), new BoardPoint(315, 350), List.of(door),
                    null)).as("nobody knows from where").isFalse();
        }

        @Test
        void turnedAndRoundOnesHaveTheirSidesWhereTheyAreDrawn() {
            MapObject turned = stairs(350, 350, 3, 1);
            turned.setRotation(90);
            MapObject spiral = stairs(350, 350, 3, 3);
            spiral.setRound(true);

            assertThat(within(turned, 270, 350, new Segment(310, 0, 310, 700))).isFalse();
            assertThat(within(turned, 270, 350, new Segment(390, 0, 390, 700))).isTrue();
            assertThat(within(spiral, 260, 260, new Segment(240, 300, 300, 240))).isFalse();
            assertThat(within(spiral, 260, 260)).isTrue();
        }
    }

    @Nested
    class Arriving {

        @Test
        void onTheirMiddle() {
            assertThat(arrival(stairs(350, 350, 1, 1), TokenSnap.FREE, 1, List.of()))
                    .isEqualTo(new BoardPoint(350, 350));
        }

        @Test
        void inASquareOfThemWhereTokensLandInSquares() {
            BoardPoint at = arrival(stairs(350, 350, 2, 2), TokenSnap.GRID, 1, List.of());

            assertThat(TokenSnap.GRID.snap(GridShape.SQUARES, at.x(), at.y(), 1)).isEqualTo(at);
            assertThat(StairsSpot.standsOn(stairs(350, 350, 2, 2), at, 1)).isTrue();
        }

        @ParameterizedTest
        @EnumSource(value = GridShape.class, names = "SQUARES", mode = EnumSource.Mode.EXCLUDE)
        void inAHexOnAHexMap(GridShape shape) {
            BoardPoint at = StairsSpot.arrival(stairs(350, 350, 1, 1), shape, TokenSnap.GRID, 1, List.of(), List.of(),
                    UnaryOperator.identity());

            assertThat(at.distanceTo(TokenSnap.GRID.snap(shape, at.x(), at.y(), 1))).isLessThan(0.01);
            assertThat(at.distanceTo(new BoardPoint(350, 350))).isLessThan(70);
        }

        @Test
        void besideWhoeverStandsThere_withNoTwoOnTheSameSpot() {
            MapObject stairs = stairs(350, 350, 1, 1);

            BoardPoint at = arrival(stairs, TokenSnap.FREE, 1, List.of(), new StairsSpot.Standing(350, 350, 1));

            assertThat(at.distanceTo(new BoardPoint(350, 350))).isEqualTo(70);
        }

        @Test
        void aLargeTokenKeepsTwiceTheDistance() {
            BoardPoint at = arrival(stairs(350, 350, 1, 1), TokenSnap.FREE, 3, List.of(),
                    new StairsSpot.Standing(350, 350, 1));

            assertThat(at.distanceTo(new BoardPoint(350, 350))).isEqualTo(140);
        }

        @Test
        void neverOnTheFarSideOfAWall() {
            // A wall right along every side but the lower one
            List<Segment> walls = List.of(new Segment(310, 310, 390, 310), new Segment(390, 310, 390, 390),
                    new Segment(310, 310, 310, 390));

            BoardPoint at = arrival(stairs(350, 350, 1, 1), TokenSnap.FREE, 1, walls,
                    new StairsSpot.Standing(350, 350, 1));

            assertThat(at.y()).isGreaterThan(390);
        }

        @Test
        void onTheSameSpotWhenNoOtherIsFree() {
            BoardPoint at = arrival(stairs(350, 350, 1, 1), TokenSnap.FREE, 1, box(310, 310, 390, 390),
                    new StairsSpot.Standing(350, 350, 1));

            assertThat(at).isEqualTo(new BoardPoint(350, 350));
        }

        @ParameterizedTest(name = "a token {0} across")
        @ValueSource(doubles = {0.5, 1, 2, 3, 4})
        void onTheSideOfAWallWhereTheirMiddleIs_whateverTheTokensSize(double size) {
            for (TokenSnap snap : TokenSnap.values()) {
                assertThat(arrival(stairs(385, 385, 1, 1), snap, size, List.of(new Segment(370, 0, 370, 900))).x())
                        .as("%s, a wall to the left", snap).isGreaterThan(370);
                assertThat(arrival(stairs(355, 385, 1, 1), snap, size, List.of(new Segment(365, 0, 365, 900))).x())
                        .as("%s, a wall to the right", snap).isLessThan(365);
            }
        }

        @Test
        void onTheirMiddle_whereEverySpotOfTheGridIsOnAWall() {
            // A corridor one square wide: a token two squares across lands on corners, all of them on its walls
            List<Segment> corridor = List.of(new Segment(0, 350, 900, 350), new Segment(0, 420, 900, 420));

            assertThat(arrival(stairs(385, 385, 1, 1), TokenSnap.GRID, 2, corridor))
                    .isEqualTo(new BoardPoint(385, 385));
        }

        @Test
        void onTheStepsOfASpiral_notShutInItsPillar() {
            MapObject spiral = stairs(350, 350, 3, 3);
            spiral.setRound(true);

            BoardPoint at = arrival(spiral, TokenSnap.FREE, 1, ring(350, 350, 20));

            assertThat(at.distanceTo(new BoardPoint(350, 350))).isBetween(20.0, 105.0);
        }

        @Test
        void outsideAPillarWiderThanAToken_howeverManySpotsItHolds() {
            MapObject spiral = stairs(350, 350, 6, 6);
            spiral.setRound(true);
            List<Segment> walls = new ArrayList<>(ring(350, 350, 90));
            walls.add(new Segment(260, 352, 440, 352)); // a wall across it, so that not all of it is in sight

            assertThat(arrival(spiral, TokenSnap.FREE, 1, walls).distanceTo(new BoardPoint(350, 350)))
                    .isBetween(88.0, 210.0);
        }

        @Test
        void notOnAWallThroughTheirMiddle_whichWouldHoldItThere() {
            BoardPoint at = arrival(stairs(350, 350, 2, 2), TokenSnap.HALF, 1,
                    List.of(new Segment(280, 350, 420, 350)));

            assertThat(at.y()).isNotEqualTo(350);
        }
    }
}
