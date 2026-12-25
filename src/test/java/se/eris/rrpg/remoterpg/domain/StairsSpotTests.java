package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.ValueSource;
import se.eris.rrpg.remoterpg.fog.Segment;

import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.function.UnaryOperator;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertTimeout;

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
        return arrival(stairs, StairsWay.UP, snap, size, own(walls), others);
    }

    private static BoardPoint arrival(MapObject stairs, StairsWay way, TokenSnap snap, double size,
                                      StairsSpot.Walls walls, StairsSpot.Standing... others) {
        return StairsSpot.arrival(stairs, way, GridShape.SQUARES, snap, size, walls, List.of(others),
                UnaryOperator.identity());
    }

    /** Walls and closed doors that belong to the room the stairs are in, or to nothing. */
    private static StairsSpot.Walls ofTheRoom(List<Segment> walls) {
        return new StairsSpot.Walls(walls, List.of());
    }

    /** Walls that belong to the stairs. */
    private static StairsSpot.Walls own(List<Segment> walls) {
        return new StairsSpot.Walls(walls, walls);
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
            return within(stairs, new BoardPoint(x, y), List.of(walls), null);
        }

        private boolean within(MapObject stairs, BoardPoint at, List<Segment> walls, BoardPoint cameFrom) {
            return StairsSpot.isWithinReach(stairs, StairsWay.UP, at, own(walls), cameFrom);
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

            assertThat(within(spiral, new BoardPoint(420, 380), walls, null)).isTrue();
            assertThat(within(spiral, new BoardPoint(420, 320), walls, null)).isTrue();
            assertThat(within(spiral, new BoardPoint(350, 352), walls, null))
                    .as("shut in the pillar").isFalse();
        }

        @Test
        void aTokenADoorWasClosedOnGoesOnlyBackWhereItCameFrom() {
            Segment door = new Segment(315, 300, 315, 400); // along the side of the stairs

            assertThat(within(stairs(350, 350, 1, 1), new BoardPoint(315, 350), List.of(door),
                    new BoardPoint(245, 350))).isFalse();
            assertThat(within(stairs(350, 350, 1, 1), new BoardPoint(315, 350), List.of(door),
                    new BoardPoint(350, 350))).isTrue();
            assertThat(within(stairs(350, 350, 1, 1), new BoardPoint(315, 350), List.of(door),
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

    /** An L-turn of the object generator, three squares by three, with walls: up the left side, then to the right. */
    @Nested
    class WalkedBesideTheirMiddle {

        private static final List<Segment> FLIGHT = List.of(new Segment(280, 490, 280, 315),
                new Segment(280, 315, 315, 280), new Segment(315, 280, 490, 280),
                new Segment(350, 490, 350, 350), new Segment(350, 350, 490, 350));

        private MapObject lTurn(Stairs.Way up) {
            MapObject flight = stairs(385, 385, 3, 3);
            flight.setStairs(new Stairs(up, null));
            return flight;
        }

        @Test
        void aTokenOnTheStepsReachesThem_andOneInTheCrookDoesNot() {
            MapObject flight = lTurn(new Stairs.Way("A", -0.3333, -0.1667));

            assertThat(StairsSpot.isWithinReach(flight, StairsWay.UP, new BoardPoint(315, 440), own(FLIGHT), null))
                    .isTrue();
            assertThat(StairsSpot.isWithinReach(flight, StairsWay.UP, new BoardPoint(450, 315), own(FLIGHT), null))
                    .as("on the second flight").isTrue();
            assertThat(StairsSpot.isWithinReach(flight, StairsWay.UP, new BoardPoint(420, 420), own(FLIGHT), null))
                    .isFalse();
        }

        @ParameterizedTest
        @EnumSource(TokenSnap.class)
        void aTokenArrivesOnTheSteps_whicheverWayTheyAreTurned(TokenSnap snap) {
            MapObject flight = lTurn(new Stairs.Way("A", -0.3333, -0.1667));
            BoardPoint at = arrival(flight, StairsWay.UP, snap, 1, own(FLIGHT));
            assertThat(at.x()).isBetween(280.0, 350.0);
            assertThat(at.y()).isBetween(280.0, 490.0);

            flight.setRotation(180);
            at = arrival(flight, StairsWay.UP, snap, 1, own(List.of()));
            assertThat(at.x()).isBetween(420.0, 490.0);
        }

        /** The GM closed the flight at both its ends: it is still the flight, not the crook beside it. */
        @ParameterizedTest
        @ValueSource(ints = {0, 90, 180, 270})
        void closedAtBothEndsTheStepsAreStillWhereTheyAre(int turned) {
            MapObject flight = lTurn(new Stairs.Way("A", -0.3333, -0.1667));
            flight.setRotation(turned);
            List<Segment> closed = new ArrayList<>(FLIGHT);
            closed.add(new Segment(490, 280, 490, 350));
            closed.add(new Segment(280, 490, 350, 490));
            StairsSpot.Walls walls = own(closed.stream().map(wall -> turned(wall, turned)).toList());

            assertThat(StairsSpot.isWithinReach(flight, StairsWay.UP, turned(420, 420, turned), walls, null))
                    .as("in the crook").isFalse();
            assertThat(StairsSpot.isWithinReach(flight, StairsWay.UP, turned(315, 440, turned), walls, null))
                    .as("on the steps").isTrue();
            for (TokenSnap snap : TokenSnap.values()) {
                BoardPoint at = arrival(flight, StairsWay.UP, snap, 1, walls);
                BoardPoint there = turned(at.x(), at.y(), -turned);
                assertThat(there.x() < 350 || there.y() < 350).as("%s arrives at %s", snap, there).isTrue();
                assertThat(Math.min(there.x(), there.y())).isGreaterThan(280);
            }
        }

        /** The point turned round the middle of the flight, clockwise. */
        private static BoardPoint turned(double x, double y, int degrees) {
            double[] at = new ObjectFrame(385, 385, degrees, 1, 1).toBoard((x - 385) / 70, (y - 385) / 70);
            return new BoardPoint(at[0], at[1]);
        }

        private static Segment turned(Segment wall, int degrees) {
            BoardPoint from = turned(wall.x1(), wall.y1(), degrees);
            BoardPoint to = turned(wall.x2(), wall.y2(), degrees);
            return new Segment(from.x(), from.y(), to.x(), to.y());
        }

        /** A spiral of the generator without an opening: a ring of walls inside its corners. */
        @Test
        void aSpiralWithoutAnOpeningIsNotTakenFromItsCorners() {
            MapObject spiral = stairs(385, 385, 3, 3);
            spiral.setStairs(new Stairs(new Stairs.Way("A", 0.0, 0.3), null));
            List<Segment> rings = new ArrayList<>(ring(385, 385, 105));
            rings.addAll(ring(385, 385, 35));

            assertThat(StairsSpot.isWithinReach(spiral, StairsWay.UP, new BoardPoint(285, 285), own(rings), null))
                    .isFalse();
            assertThat(StairsSpot.isWithinReach(spiral, StairsWay.UP, new BoardPoint(385, 315), own(rings), null))
                    .as("on the steps across the pillar").isTrue();
        }

        /** The spot is kept rounded, here 0.007 px beyond the line the door is on. */
        @ParameterizedTest
        @ValueSource(ints = {0, 90, 180, 270})
        void aDoorOnTheGridLineTheSpotIsOnShutsThem(int turned) {
            MapObject flight = lTurn(new Stairs.Way("A", -0.3333, -0.1667));
            flight.setRotation(turned);
            Segment door = turned(new Segment(280, 350, 350, 350), turned);

            assertThat(StairsSpot.isShut(flight, StairsWay.UP, ofTheRoom(List.of(door)))).isTrue();
            for (int y : new int[]{320, 440}) {
                assertThat(StairsSpot.isWithinReach(flight, StairsWay.UP, turned(315, y, turned),
                        ofTheRoom(List.of(door)), null)).isFalse();
            }
            Segment further = turned(new Segment(280, 360, 350, 360), turned);
            assertThat(StairsSpot.isShut(flight, StairsWay.UP, ofTheRoom(List.of(further)))).isFalse();
        }

        /** The rounding grows with the stairs: here the spot is 0.063 px beyond the line the door is on. */
        @ParameterizedTest
        @ValueSource(ints = {0, 90, 180, 270})
        void soDoesOneOverTheSpotOfVeryWideStairs(int turned) {
            MapObject wide = stairs(1750, 385, 19, 3);
            wide.setStairs(new Stairs(new Stairs.Way("A", -0.0789, 0.0), null));
            wide.setRotation(turned);
            ObjectFrame frame = new ObjectFrame(1750, 385, turned, 1, 1);

            assertThat(StairsSpot.isShut(wide, StairsWay.UP, ofTheRoom(List.of(across(frame, 1645))))).isTrue();
            assertThat(StairsSpot.isShut(wide, StairsWay.UP, ofTheRoom(List.of(across(frame, 1644))))).isFalse();
        }

        /** Their middle is not kept rounded, so a wall beside it is beside it, however wide the stairs. */
        @Test
        void aWallBesideTheMiddleOfVeryWideStairsDoesNotShutThem() {
            MapObject wide = stairs(1750, 1750, 50, 50);
            wide.setStairs(new Stairs(new Stairs.Way("A"), null));

            assertThat(StairsSpot.isShut(wide, StairsWay.UP,
                    ofTheRoom(List.of(new Segment(1750.2, 1700, 1750.2, 1800))))).isFalse();
            assertThat(StairsSpot.isShut(wide, StairsWay.UP,
                    ofTheRoom(List.of(new Segment(1750, 1700, 1750, 1800))))).isTrue();
        }

        /** A door across the wide stairs, at {@code x} before they are turned. */
        private static Segment across(ObjectFrame frame, double x) {
            double[] from = frame.toBoard((x - 1750) / 70, -1.5);
            double[] to = frame.toBoard((x - 1750) / 70, 1.5);
            return new Segment(from[0], from[1], to[0], to[1]);
        }

        @Test
        void onARoundObjectTheSpotIsNeverBesideIt() {
            MapObject round = stairs(385, 385, 4, 4);
            round.setRound(true);
            round.setStairs(new Stairs(new Stairs.Way("A", 0.5, 0.5), null));

            assertThat(arrival(round, StairsWay.UP, TokenSnap.FREE, 1, own(List.of()))
                    .distanceTo(new BoardPoint(385, 385))).isLessThanOrEqualTo(140.001);
        }

        @Test
        void eachWayHasASpotOfItsOwn() {
            MapObject both = stairs(385, 385, 3, 3);
            both.setStairs(new Stairs(new Stairs.Way("B", -0.3, 0.0), new Stairs.Way("A", 0.3, 0.0)));
            StairsSpot.Walls parted = own(List.of(new Segment(385, 0, 385, 900)));

            assertThat(arrival(both, StairsWay.UP, TokenSnap.FREE, 1, parted).x()).isLessThan(385);
            assertThat(arrival(both, StairsWay.DOWN, TokenSnap.FREE, 1, parted).x()).isGreaterThan(385);
            assertThat(StairsSpot.isWithinReach(both, StairsWay.UP, new BoardPoint(320, 385), parted, null)).isTrue();
            assertThat(StairsSpot.isWithinReach(both, StairsWay.DOWN, new BoardPoint(320, 385), parted, null))
                    .isFalse();
        }
    }

    @ParameterizedTest
    @CsvSource({"1, 34, false", "2, 65, false", "2, 65, true", "3, 35, false", "2.5, 65, false", "4, 50, true"})
    void aRoomSmallerThanItsStairsIsNotOpenOutside(double across, double wall, boolean round) {
        MapObject stairs = stairs(0, 0, across, across);
        stairs.setRound(round);
        List<Segment> room = box(-wall, -wall, wall, wall);
        StairsSpot.Walls closed = ofTheRoom(room);

        assertThat(StairsSpot.isWithinReach(stairs, StairsWay.UP, new BoardPoint(-Math.min(across * 35, wall + 2), 0),
                closed, null)).as("from outside").isFalse();
        assertThat(StairsSpot.isWithinReach(stairs, StairsWay.UP, new BoardPoint(-10, 0), closed, null))
                .as("from inside").isTrue();
        for (TokenSnap snap : TokenSnap.values()) {
            BoardPoint at = arrival(stairs, StairsWay.UP, snap, 1, closed);
            assertThat(Math.max(Math.abs(at.x()), Math.abs(at.y()))).as("%s", snap).isLessThan(wall);
        }
    }

    /** A door across the middle of a flight: closed, nobody gets past it by the stairs, whichever way they are turned. */
    @ParameterizedTest
    @ValueSource(ints = {0, 90, 180, 270})
    void aWallOverWhereTheyAreWalkedShutsThem(int turned) {
        MapObject flight = stairs(0, 0, 1, 2);
        flight.setRotation(turned);
        boolean upright = turned % 180 == 0;
        Segment door = upright ? new Segment(-300, 0, 300, 0) : new Segment(0, -300, 0, 300);
        for (Stairs.Way way : List.of(new Stairs.Way("A"), new Stairs.Way("A", 0.0, 0.0))) {
            flight.setStairs(new Stairs(way, null));
            for (int side : new int[]{-30, 30}) {
                BoardPoint beside = upright ? new BoardPoint(0, side) : new BoardPoint(side, 0);
                assertThat(StairsSpot.isWithinReach(flight, StairsWay.UP, beside, ofTheRoom(List.of(door)), null))
                        .isFalse();
            }
            for (TokenSnap snap : TokenSnap.values()) {
                assertThat(arrival(flight, StairsWay.UP, snap, 1, ofTheRoom(List.of(door)))).as("%s", snap)
                        .isEqualTo(new BoardPoint(0, 0));
            }
        }
    }

    /** The middle on the inner line of a thick wall: the token does not come out beyond its outer one. */
    @Test
    void aThickWallIsNotPassedFromItsInnerFace() {
        List<Segment> thick = List.of(new Segment(0, -700, 0, 700), new Segment(-14, -700, -14, 700));

        assertThat(arrival(stairs(0, 0, 2, 2), StairsWay.UP, TokenSnap.FREE, 1, ofTheRoom(thick)).x())
                .isGreaterThan(-14);
    }

    /** A spiral that keeps no spot: from its pillar the nearest spot on this side of the room's wall. */
    @Test
    void outOfThePillarIsNeverPastAWallOfTheRoom() {
        List<Segment> pillar = ring(0, 0, 52.5);
        List<Segment> walls = new ArrayList<>(pillar);
        walls.add(new Segment(-60, -700, -60, 700));
        StairsSpot.Walls round = new StairsSpot.Walls(walls, pillar);
        MapObject spiral = stairs(0, 0, 3, 3);

        for (TokenSnap snap : TokenSnap.values()) {
            assertThat(arrival(spiral, StairsWay.UP, snap, 1, round).x()).as("%s", snap).isGreaterThan(-60);
        }
        assertThat(StairsSpot.isWithinReach(spiral, StairsWay.UP, new BoardPoint(-80, 0), round, null)).isFalse();
        assertThat(StairsSpot.isWithinReach(spiral, StairsWay.UP, new BoardPoint(70, 0), round, null)).isTrue();
    }

    /** A spiral closed all round has no way in, not even by the corners of its square outside the ring. */
    @ParameterizedTest
    @ValueSource(doubles = {1.5, 2, 2.5, 3, 3.5, 4, 5})
    void aSpiralClosedAllRoundIsNotOpenAtItsCorners(double across) {
        List<Segment> walls = new ArrayList<>(ring(0, 0, 10.5));
        walls.addAll(ring(0, 0, across * 35));
        double corner = across * 35 - 2;

        assertThat(StairsSpot.isWithinReach(stairs(0, 0, across, across), StairsWay.UP,
                new BoardPoint(-corner, -corner), own(walls), null)).isFalse();
    }

    /** Of a pillar's walls only those that belong to the stairs count as theirs, and a door in it never does. */
    @Test
    void onlyTheWallsThatBelongToTheStairsAreTheirOwn() {
        MapObject stairs = stairs(0, 0, 2, 2);
        List<Wall> walls = new ArrayList<>();
        for (UUID owner : Arrays.asList(stairs.getId(), UUID.randomUUID(), null)) {
            Wall wall = new Wall(stairs.getSessionId(), stairs.getMapId(), walls.size(), 0, 5, 5, WallKind.WALL);
            wall.setObjectId(owner);
            walls.add(wall);
        }
        Wall door = new Wall(stairs.getSessionId(), stairs.getMapId(), 9, 0, 5, 5, WallKind.DOOR);
        door.setObjectId(stairs.getId());
        walls.add(door);

        StairsSpot.Walls round = StairsSpot.Walls.of(walls, stairs);

        assertThat(round.stopping()).hasSize(4);
        assertThat(round.own()).containsExactly(new Segment(0, 0, 5, 5));
    }

    /** Where thousands of walls cross the stairs a search gives up early, and then lets nobody through. */
    @Test
    void amongVeryManyWallsASearchEndsSoon_andFindsNoWay() {
        List<Segment> walls = new ArrayList<>(box(-196, -196, 196, 196));
        walls.addAll(box(304, -196, 696, 196));
        while (walls.size() < 2000) {
            double aside = walls.size() * 0.01;
            walls.add(new Segment(-4000 - aside, 2500, 2500, -4000 - aside));
        }
        MapObject stairs = stairs(0, 0, 50, 50);

        assertTimeout(Duration.ofSeconds(5), () -> {
            for (int i = 0; i < 50; i++) { // a tenth of a second each before
                assertThat(StairsSpot.isWithinReach(stairs, StairsWay.UP, new BoardPoint(500, 0), own(walls), null))
                        .isFalse();
            }
        });
    }

    /** Stairs in a stairwell a little narrower than they are, its door closed: a door is no reason to be outside. */
    @Test
    void behindAClosedDoorStairsAreStillInside() {
        List<Segment> walls = List.of(new Segment(352, 352, 418, 352), new Segment(418, 352, 418, 418),
                new Segment(418, 418, 352, 418));
        List<Segment> withDoor = new ArrayList<>(walls);
        withDoor.add(new Segment(352, 418, 352, 352));
        StairsSpot.Walls closed = ofTheRoom(withDoor);

        assertInside(closed);
        assertInside(own(withDoor)); // nor with walls of their own, as there is no room for a token outside
    }

    private static void assertInside(StairsSpot.Walls closed) {
        for (TokenSnap snap : TokenSnap.values()) {
            assertThat(arrival(stairs(385, 385, 1, 1), StairsWay.UP, snap, 1, closed)).as("%s", snap)
                    .isEqualTo(new BoardPoint(385, 385));
        }
        assertThat(StairsSpot.isWithinReach(stairs(385, 385, 1, 1), StairsWay.UP, new BoardPoint(385, 385), closed,
                null)).isTrue();
        assertThat(StairsSpot.isWithinReach(stairs(385, 385, 1, 1), StairsWay.UP, new BoardPoint(350, 385), closed,
                null)).isFalse();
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
            BoardPoint at = StairsSpot.arrival(stairs(350, 350, 1, 1), StairsWay.UP, shape, TokenSnap.GRID, 1,
                    own(List.of()), List.of(),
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
