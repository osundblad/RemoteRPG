package se.eris.rrpg.remoterpg.fog;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.WallDto;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Random;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

/**
 * A field of vision is made of what is in view alone: it is the same polygon, number for number, whatever stands
 * behind a wall, beyond the radius or further into a darkness than the view goes; and it is the shape of what the
 * origin sees, told here by trying every wall for every point.
 */
class VisibilityOutOfViewTests {

    private static final double OX = 500;
    private static final double OY = 500;

    private static List<Segment> walls(Random random, int count) {
        List<Segment> walls = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            double x = random.nextDouble() * 1000;
            double y = random.nextDouble() * 1000;
            // Long walls that cross each other, and short ones
            double reach = random.nextBoolean() ? 400 : 60;
            walls.add(new Segment(x, y, x + (random.nextDouble() - 0.5) * reach, y + (random.nextDouble() - 0.5) * reach));
        }
        return walls;
    }

    /** Rooms on a grid of 70: walls that meet at corners, end on each other and go on in a line. */
    private static List<Segment> rooms(Random random) {
        List<Segment> walls = new ArrayList<>();
        for (int i = 0; i < 40; i++) {
            int x = 70 * random.nextInt(15);
            int y = 70 * random.nextInt(15);
            int length = 70 * (1 + random.nextInt(4));
            walls.add(random.nextBoolean() ? new Segment(x, y, x + length, y) : new Segment(x, y, x, y + length));
        }
        return walls;
    }

    private static Visibility.Darkness darkness(double x, double y, double width, double height, double depth) {
        return new Visibility.Darkness(new double[]{x, y, x + width, y, x + width, y + height, x, y + height}, depth);
    }

    private static List<Visibility.Darkness> darknesses(Random random, int count) {
        List<Visibility.Darkness> areas = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            areas.add(darkness(random.nextDouble() * 900, random.nextDouble() * 900, 40 + random.nextDouble() * 250,
                    40 + random.nextDouble() * 250, 10 + random.nextDouble() * 80));
        }
        return areas;
    }

    /** How far along the ray from the origin it meets the segment, and where along the segment: null when not. */
    private static double[] meets(double ox, double oy, double dx, double dy, Segment s) {
        double sx = s.x2() - s.x1();
        double sy = s.y2() - s.y1();
        double denominator = dx * sy - dy * sx;
        if (Math.abs(denominator) < 1e-12) {
            return null;
        }
        double t = ((s.x1() - ox) * sy - (s.y1() - oy) * sx) / denominator;
        double u = ((s.x1() - ox) * dy - (s.y1() - oy) * dx) / denominator;
        return t < 0 || u < 0 || u > 1 ? null : new double[]{t, u};
    }

    /** Where a ray from the origin enters and leaves the darkness, as distances along it; null when it misses. */
    private static double[] through(double ox, double oy, double dx, double dy, Visibility.Darkness area) {
        double[] outline = area.outline();
        double enter = Double.POSITIVE_INFINITY;
        double leave = 0;
        for (int corner = 0; corner < outline.length / 2; corner++) {
            double[] met = meets(ox, oy, dx, dy, Polygon.edge(outline, corner));
            if (met != null) {
                enter = Math.min(enter, met[0]);
                leave = Math.max(leave, met[0]);
            }
        }
        if (Polygon.contains(outline, ox, oy)) {
            return new double[]{0, leave};
        }
        return enter == Double.POSITIVE_INFINITY ? null : new double[]{enter, leave};
    }

    /**
     * Whether the point is in view from the origin (more than {@code spare} short of being so: not), trying every
     * wall and every darkness: within the radius, with no wall across the line to it, and no further into a darkness
     * than its depth.
     */
    private static boolean inView(double ox, double oy, double radius, List<Segment> walls,
                                  List<Visibility.Darkness> darkness, double x, double y, double spare) {
        double distance = Math.hypot(x - ox, y - oy);
        if (distance > radius + spare) {
            return false;
        }
        double dx = (x - ox) / distance;
        double dy = (y - oy) / distance;
        for (Segment wall : walls) {
            double[] met = meets(ox, oy, dx, dy, wall);
            double length = wall.length();
            if (met != null && met[0] < distance - spare && met[1] * length >= spare && (1 - met[1]) * length >= spare) {
                return false;
            }
        }
        for (Visibility.Darkness area : darkness) {
            double[] in = through(ox, oy, dx, dy, area);
            if (in != null && in[1] - in[0] > area.depth() + spare && distance > in[0] + area.depth() + spare) {
                return false;
            }
        }
        return true;
    }

    /** The area within the outline. */
    private static double area(double[] polygon) {
        double twice = 0;
        for (int i = 0; i < polygon.length; i += 2) {
            int j = (i + 2) % polygon.length;
            twice += polygon[i] * polygon[j + 1] - polygon[j] * polygon[i + 1];
        }
        return Math.abs(twice) / 2;
    }

    /** How far the point is from the outline. */
    private static double offOutline(double[] polygon, double x, double y) {
        double nearest = Double.POSITIVE_INFINITY;
        for (int corner = 0; corner < polygon.length / 2; corner++) {
            nearest = Math.min(nearest, Polygon.edge(polygon, corner).distanceTo(x, y));
        }
        return nearest;
    }

    /**
     * How many of some thousand points within the radius the polygon has on the wrong side: in it but out of view, or
     * in view but not in it. A point nearer the outline than {@code close} (and that much more for each pixel from
     * the origin, {@code closeByDistance}) is not counted: a ray passes a hair beside a wall's end, and the view into
     * a darkness is followed in steps.
     */
    private static List<String> wrong(double[] polygon, double radius, List<Segment> walls,
                                      List<Visibility.Darkness> darkness, Random random, double close,
                                      double closeByDistance) {
        List<String> wrong = new ArrayList<>();
        for (int i = 0; i < 6000; i++) {
            double x = OX + (random.nextDouble() - 0.5) * 2 * radius;
            double y = OY + (random.nextDouble() - 0.5) * 2 * radius;
            double distance = Math.hypot(x - OX, y - OY);
            double near = close + closeByDistance * distance;
            if (distance > radius - near || distance < 1 || offOutline(polygon, x, y) < near) {
                continue;
            }
            boolean nearAWall = walls.stream().anyMatch(wall -> wall.distanceTo(x, y) < near);
            boolean seen = inView(OX, OY, radius, walls, darkness, x, y, 0);
            if (!nearAWall && seen != Polygon.contains(polygon, x, y)) {
                wrong.add(x + "," + y + (seen ? " in view" : " out of view"));
            }
        }
        return wrong;
    }

    @Nested
    class TheShape {

        @ParameterizedTest
        @ValueSource(longs = {1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20})
        void amongWallsThatCross_thePolygonHoldsWhatIsInView_andNothingElse(long seed) {
            Random random = new Random(seed);
            List<Segment> walls = walls(random, 20 + random.nextInt(120));
            double radius = 150 + random.nextDouble() * 350;

            double[] polygon = Visibility.sight(OX, OY, radius, walls).polygon();

            assertThat(wrong(polygon, radius, walls, List.of(), random, 0.05, 0)).isEmpty();
            // Every ray ended on the outline: no corner the view has is left out.
            double[] every = Visibility.sight(OX, OY, radius, walls, List.of(), true).polygon();
            for (int i = 0; i < every.length; i += 2) {
                assertThat(offOutline(polygon, every[i], every[i + 1])).as("ray %d", i / 2).isLessThan(1e-4);
            }
            assertThat(polygon.length).isLessThan(every.length);
        }

        @ParameterizedTest
        @ValueSource(longs = {1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25,
                26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40})
        void amongWallsDrawnFromCornerToCornerOfTheGrid_thePolygonHoldsWhatIsInView(long seed) {
            // Seen from the middle of a square, ends of walls lie straight left, right, up and down of the origin, and
            // many in one direction: where the fixed directions are, and where the way round begins and ends
            Random random = new Random(seed);
            for (int map = 0; map < 40; map++) {
                List<Segment> walls = new ArrayList<>();
                for (int i = 4 + random.nextInt(12); i > 0; i--) {
                    double x = 35 * random.nextInt(31);
                    double y = 35 * random.nextInt(31);
                    double reach = random.nextBoolean() ? 6 : 30;
                    double x2 = x + 35 * Math.rint((random.nextDouble() - 0.5) * reach);
                    double y2 = y + 35 * Math.rint((random.nextDouble() - 0.5) * reach);
                    Segment wall = new Segment(x, y, x2, y2);
                    if (wall.length() > 0 && wall.distanceTo(525, 525) > 1) {
                        walls.add(wall);
                    }
                }
                double radius = 140 + 70 * random.nextInt(9);

                double[] polygon = Visibility.sight(525, 525, radius, walls).polygon();

                double[] every = Visibility.sight(525, 525, radius, walls, List.of(), true).polygon();
                for (int i = 0; i < every.length; i += 2) {
                    assertThat(offOutline(polygon, every[i], every[i + 1])).as("map %d, ray %d", map, i / 2)
                            .isLessThan(1e-4);
                }
            }
        }

        @Test
        void whereAWallEndsStraightLeftOfTheOrigin_theViewTurnsAtEveryCrossingOfTheWallsBeyondIt() {
            // The way round begins straight left: at the end of the third wall, with the first one behind it, which
            // the second crosses at (759.5, 407.75)
            double[] polygon = Visibility.sight(805, 665, 840, List.of(new Segment(700, 735, 770, 350),
                    new Segment(735, 420, 805, 385), new Segment(770, 665, 175, 1225))).polygon();

            boolean corner = false;
            for (int i = 0; i < polygon.length; i += 2) {
                corner |= Math.hypot(polygon[i] - 759.5, polygon[i + 1] - 407.75) < 1e-4;
            }
            assertThat(corner).as("a corner where the walls cross").isTrue();
            assertThat(Polygon.contains(polygon, 730, 600)).as("before the wall behind").isTrue();
        }

        @Test
        void whereAWallRunsThroughACornerOfADarkness_theViewEndsOnTheWallAndOnTheDarkness_notBehindThem() {
            // Nothing is seen into the darkness; the wall cuts a few pixels off its corner on the origin's side
            Segment wall = new Segment(777.7309592187817, 775.7106681665069, 1278.2699092126038, 1446.8267977048367);
            Visibility.Darkness dark = new Visibility.Darkness(new double[]{1126.3843730240283, 1422.5850275366304,
                    1266.3843730240283, 1422.5850275366304, 1266.3843730240283, 1702.5850275366304,
                    1126.3843730240283, 1702.5850275366304}, 0);

            double[] polygon = Visibility.sight(867.5695807573479, 807.5118110226807, 840, List.of(wall),
                    List.of(dark)).polygon();

            assertThat(Polygon.contains(polygon, 1100, 1195)).as("before the wall").isTrue();
            assertThat(Polygon.contains(polygon, 1100, 1220)).as("behind the wall").isFalse();
            assertThat(Polygon.contains(polygon, 1240, 1405)).as("behind the wall by the darkness").isFalse();
            assertThat(Polygon.contains(polygon, 1263, 1430)).as("in the darkness").isFalse();
        }

        @Test
        void aWallStraightLeftOfTheOrigin_whereTheWayRoundBeginsAndEnds_isSeenAsOneStretch() {
            // From (400, 300) to (400, 700), seen from 100 to the right of its middle within 150: 112 to either side
            List<Visibility.Glimpse> seen = Visibility.sight(OX, OY, 150, List.of(new Segment(400, 300, 400, 700)))
                    .glimpses();

            assertThat(seen).hasSize(1);
            assertThat(seen.getFirst().from()).isCloseTo(0.5 - Math.sqrt(150 * 150 - 100 * 100) / 400, within(1e-6));
            assertThat(seen.getFirst().to()).isCloseTo(0.5 + Math.sqrt(150 * 150 - 100 * 100) / 400, within(1e-6));
            // And a wall that ends less than a pixel below that line is seen up to its end
            assertThat(Visibility.sight(OX, OY, 150, List.of(new Segment(400, 300, 400, 500.5))).glimpses())
                    .singleElement().satisfies(glimpse -> assertThat(glimpse.to()).isEqualTo(1));
        }

        @Test
        void whereTheViewEndsInADarknessBetweenTwoOfItsDirectionsOnly_itStillGoesAlongTheWallBesideIt() {
            // The wall runs into a darkness that is seen three squares into. Its far end is hidden in it, in less
            // than half a degree of the view, with the wall to one side and the open board, seen through a corner
            // of the darkness, to the other
            Segment wall = new Segment(785.9068095503789, 691.261842752468, 1435.8139229112458, 1260.535782174585);
            Visibility.Darkness dark = new Visibility.Darkness(new double[]{1211.6039626416436, 998.7644510936684,
                    1561.6039626416436, 998.7644510936684, 1561.6039626416436, 1208.7644510936684,
                    1211.6039626416436, 1208.7644510936684}, 210);

            double[] polygon = Visibility.sight(803.103231280882, 733.634654605389, 840, List.of(wall), List.of(dark))
                    .polygon();

            // Before the wall all the way to the darkness, and past the darkness's corner to the board's edge
            assertThat(Polygon.contains(polygon, 1000, 885)).as("before the wall").isTrue();
            assertThat(Polygon.contains(polygon, 1190, 1050)).as("before the wall by the darkness").isTrue();
            assertThat(Polygon.contains(polygon, 1300, 1330)).as("past the darkness").isTrue();
            assertThat(Polygon.contains(polygon, 1000, 870)).as("behind the wall").isFalse();
        }

        @ParameterizedTest
        @ValueSource(doubles = {0.5, 0.1, 0.02, 0.01, 0.005, 0.002, 0.0011, 0.0005, 0.0002, 0.00011})
        void fromOutsideACornerOfAClosedRoom_howeverNear_nothingOfTheRoomIsInView(double off) {
            // 350 by 210, its lower left corner at (350, 350); and one five times as long
            List<Segment> room = List.of(new Segment(350, 350, 700, 350), new Segment(350, 140, 700, 140),
                    new Segment(350, 140, 350, 350), new Segment(700, 140, 700, 350));
            List<Segment> hall = List.of(new Segment(350, 350, 2100, 350), new Segment(350, 140, 2100, 140),
                    new Segment(350, 140, 350, 350), new Segment(2100, 140, 2100, 350));
            // Below the corner, left of it, and out from it
            for (double[] from : new double[][]{{350, 350 + off}, {350 - off, 350}, {350 - off, 350 + off},
                    {350.0005, 350 + off}}) {
                for (List<Segment> walls : List.of(room, hall)) {
                    double[] polygon = Visibility.sight(from[0], from[1], 2100, walls).polygon();
                    for (double[] inside : new double[][]{{525, 245}, {371, 330}, {680, 160}, {400, 200}}) {
                        assertThat(Polygon.contains(polygon, inside[0], inside[1]))
                                .as("from %s, %s: %s, %s", from[0], from[1], inside[0], inside[1]).isFalse();
                    }
                }
            }
        }

        @Test
        void fromOutsideACornerOfARoomTurnedOffTheGrid_inLineWithOneOfItsWalls_nothingOfTheRoomIsInView() {
            // 1750 by 70; the viewer a hundredth of a pixel beyond the corner where the long wall ends
            List<Segment> room = List.of(
                    new Segment(697.2578641619963, 583.8634144757934, 707.3451709815524, 653.1327889577976),
                    new Segment(707.3451709815524, 653.1327889577976, -1024.3891910685527, 905.3154594467012),
                    new Segment(-1024.3891910685527, 905.3154594467012, -1034.476497888109, 836.046084964697),
                    new Segment(-1034.476497888109, 836.046084964697, 697.2578641619963, 583.8634144757934));

            double[] polygon = Visibility.sight(-1024.4038457399222, 905.3175935235215, 92.46243630694194, room)
                    .polygon();

            assertThat(polygon).isNotEmpty();
            assertThat(Polygon.contains(polygon, -1021.4925557823208, 904.3883650509916)).as("in the room").isFalse();
        }

        @Test
        void fromInARoom_rightBesideAWallThatGoesOnPastTheRadius_nothingOutsideTheRoomIsInView() {
            // 4000 by 210; the viewer half a thousandth of a pixel from the wall along y = 245
            List<Segment> room = List.of(new Segment(5260, 245, 1260, 245), new Segment(5260, 455, 5260, 245),
                    new Segment(5260, 455, 1260, 455), new Segment(1260, 455, 1260, 245));

            for (double off : new double[]{1.01e-4, 2e-4, 5.821559293e-4, 7e-4}) {
                double[] polygon = Visibility.sight(3449.52222700675, 245 + off, 2100, room).polygon();

                assertThat(Polygon.contains(polygon, 3449, 350)).as("%s: in the room", off).isTrue();
                assertThat(Polygon.contains(polygon, 1660, 455.5)).as("%s: outside the room", off).isFalse();
                assertThat(Polygon.contains(polygon, 1500, 470)).as("%s: 15 px outside the room", off).isFalse();
                assertThat(Polygon.contains(polygon, 3000, 240)).as("%s: behind the wall", off).isFalse();
            }
        }

        @Test
        void fromNearerAWallThanAMoveEverEnds_nothingIsSeen() {
            List<Segment> walls = List.of(new Segment(735, 0, 735, 400), new Segment(800, 100, 900, 300));

            assertThat(Visibility.sight(735.00001, 186.7, 630, walls).polygon()).isEmpty();
            assertThat(Visibility.sight(735.000002, 186.7, 630, walls).polygon()).isEmpty();
            // A move that a wall stops ends a thousandth of a pixel from it
            assertThat(Visibility.sight(735.001, 186.7, 630, walls).polygon()).isNotEmpty();
        }

        @Test
        void whereAWallGoesIntoADarknessBetweenTwoOfItsDirections_theViewStillGoesAlongTheWallToIt() {
            // The wall leaves the circle a pixel into a darkness nothing is seen into, which the circle cuts a
            // corner of there: the view ends in the darkness in less than half a degree, with the wall to one side
            // and the open board to the other
            Segment wall = new Segment(945, 245, 1015, -455);
            Visibility.Darkness dark = darkness(980, -140, 280, 350, 0);

            double[] polygon = Visibility.sight(665, 665, 840, List.of(wall), List.of(dark)).polygon();

            assertThat(Polygon.contains(polygon, 960, 0)).as("before the wall").isTrue();
            assertThat(Polygon.contains(polygon, 973, -90)).as("before the wall by the darkness").isTrue();
            assertThat(Polygon.contains(polygon, 800, -100)).as("the open board beside it").isTrue();
            assertThat(Polygon.contains(polygon, 985, 0)).as("behind the wall, in the darkness").isFalse();
            assertThat(polygon).as("where the wall goes into the darkness").containsSequence(980, -105);
        }

        @ParameterizedTest
        @ValueSource(longs = {1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12})
        void amongRoomsOnAGrid_thePolygonHoldsWhatIsInView_andNothingElse(long seed) {
            Random random = new Random(seed);
            List<Segment> walls = rooms(random);
            double radius = 140 + 70 * random.nextInt(5);

            // The origin in the middle of a square: many walls' ends in the same direction, some straight away
            double[] polygon = Visibility.sight(525, 525, radius, walls).polygon();

            List<String> wrong = new ArrayList<>();
            for (int i = 0; i < 6000; i++) {
                double x = 525 + (random.nextDouble() - 0.5) * 2 * radius;
                double y = 525 + (random.nextDouble() - 0.5) * 2 * radius;
                double distance = Math.hypot(x - 525, y - 525);
                boolean nearAWall = walls.stream().anyMatch(wall -> wall.distanceTo(x, y) < 0.05);
                if (distance > radius - 0.05 || distance < 1 || nearAWall || offOutline(polygon, x, y) < 0.05) {
                    continue;
                }
                if (inView(525, 525, radius, walls, List.of(), x, y, 0) != Polygon.contains(polygon, x, y)) {
                    wrong.add(x + "," + y);
                }
            }
            assertThat(wrong).isEmpty();
        }

        @ParameterizedTest
        @ValueSource(longs = {1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12})
        void amongDarknesses_thePolygonHoldsWhatIsInView_toWithinTheStepItIsFollowedIn(long seed) {
            Random random = new Random(seed);
            List<Segment> walls = walls(random, 10 + random.nextInt(40));
            List<Visibility.Darkness> darkness = darknesses(random, 1 + random.nextInt(6));
            double radius = 200 + random.nextDouble() * 300;

            double[] polygon = Visibility.sight(OX, OY, radius, walls, darkness).polygon();

            // Half a degree is 0.0087 of the distance; where the view goes into a darkness along its side, more
            assertThat(wrong(polygon, radius, walls, darkness, random, 2, 0.02)).isEmpty();
        }

        @Test
        void whereTwoWallsCross_theViewHasItsCornerAtTheCrossing() {
            // Two walls that cross right in front of the origin: no end of either is where the view turns
            List<Segment> walls = List.of(new Segment(300, 300, 700, 420), new Segment(300, 420, 700, 300));

            double[] polygon = Visibility.sight(OX, OY, 300, walls).polygon();

            boolean corner = false;
            for (int i = 0; i < polygon.length; i += 2) {
                corner |= polygon[i] == 500 && polygon[i + 1] == 360;
            }
            assertThat(corner).as("a corner at the crossing").isTrue();
            assertThat(Polygon.contains(polygon, 500, 365)).isTrue();
            assertThat(Polygon.contains(polygon, 500, 355)).isFalse();
            // To the left of it the other wall is the nearer one, at y = 384
            assertThat(Polygon.contains(polygon, 420, 390)).isTrue();
            assertThat(Polygon.contains(polygon, 420, 378)).isFalse();
        }

        @Test
        void amongWallsThatOnlyCross_theViewHasACornerAtEachCrossingInView_andNoOther() {
            // Forty long walls round the origin, 100 from it, each crossing its neighbors on both sides and reaching
            // beyond the radius: no end of any of them is in view
            List<Segment> walls = new ArrayList<>();
            for (int i = 0; i < 40; i++) {
                double angle = Math.toRadians(9 * i + 2);
                double x = OX + 100 * Math.cos(angle);
                double y = OY + 100 * Math.sin(angle);
                walls.add(new Segment(x + 300 * Math.sin(angle), y - 300 * Math.cos(angle), x - 300 * Math.sin(angle),
                        y + 300 * Math.cos(angle)));
            }

            double[] polygon = Visibility.sight(OX, OY, 250, walls).polygon();

            assertThat(polygon).hasSize(2 * 40);
            for (int i = 0; i < polygon.length; i += 2) {
                assertThat(Math.hypot(polygon[i] - OX, polygon[i + 1] - OY)).as("corner %d", i / 2)
                        .isCloseTo(100 / Math.cos(Math.toRadians(4.5)), within(1e-4));
            }
            assertThat(wrong(polygon, 250, walls, List.of(), new Random(1), 0.05, 0)).isEmpty();
        }

        @Test
        void aWallThatLeavesTheCircle_hasItsCornerWhereItDoes() {
            // 100 above the origin, from its middle to far beyond a radius of 200
            double[] polygon = Visibility.sight(OX, OY, 200, List.of(new Segment(500, 400, 900, 400))).polygon();

            double leaves = 500 + Math.sqrt(200.0 * 200 - 100 * 100);
            boolean corner = false;
            for (int i = 0; i < polygon.length; i += 2) {
                corner |= Math.hypot(polygon[i] - leaves, polygon[i + 1] - 400) < 1e-4;
                assertThat(Math.abs(polygon[i + 1] - 400) < 1e-4 && polygon[i] > leaves + 1e-4)
                        .as("a corner on the wall beyond the radius").isFalse();
            }
            assertThat(corner).as("a corner where the wall leaves the circle").isTrue();
        }
    }

    @Nested
    class WhatIsOutOfView {

        /** A short wall round a spot that is out of view with a pixel to spare along all of it; null when none is. */
        private static Segment hidden(Random random, double radius, List<Segment> walls,
                                      List<Visibility.Darkness> darkness) {
            for (int attempt = 0; attempt < 400; attempt++) {
                double x = OX + (random.nextDouble() - 0.5) * 3 * radius;
                double y = OY + (random.nextDouble() - 0.5) * 3 * radius;
                Segment wall = new Segment(x, y, x + (random.nextDouble() - 0.5) * 60, y + (random.nextDouble() - 0.5) * 60);
                if (outOfView(wall, radius, walls, darkness)) {
                    return wall;
                }
            }
            return null;
        }

        private static boolean outOfView(Segment wall, double radius, List<Segment> walls,
                                         List<Visibility.Darkness> darkness) {
            return outOfView(wall, OX, OY, radius, walls, darkness);
        }

        private static boolean outOfView(Segment wall, double ox, double oy, double radius, List<Segment> walls,
                                         List<Visibility.Darkness> darkness) {
            int steps = (int) Math.ceil(wall.length() / 0.2);
            for (int step = 0; step <= steps; step++) {
                double[] point = wall.pointAt((double) step / Math.max(1, steps));
                if (inView(ox, oy, radius, walls, darkness, point[0], point[1], 1)) {
                    return false;
                }
            }
            return true;
        }

        /** The stretches of wall in view, each with its wall itself: which number a wall has is nothing seen. */
        private static List<String> stretches(Visibility.Sight sight, List<Segment> walls) {
            return sight.glimpses().stream()
                    .map(glimpse -> walls.get(glimpse.wall()) + " " + glimpse.from() + " " + glimpse.to()).toList();
        }

        @ParameterizedTest
        @ValueSource(longs = {1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24})
        void wallsOutOfViewChangeNoNumberOfThePolygon(long seed) {
            Random random = new Random(seed);
            List<Segment> walls = seed % 3 == 0 ? rooms(random) : walls(random, 15 + random.nextInt(60));
            List<Visibility.Darkness> darkness = seed % 2 == 0 ? darknesses(random, 1 + random.nextInt(4)) : List.of();
            double radius = 150 + random.nextDouble() * 300;
            Visibility.Sight before = Visibility.sight(OX, OY, radius, walls, darkness);

            List<Segment> more = new ArrayList<>(walls);
            int added = 0;
            for (int i = 0; i < 12; i++) {
                Segment wall = hidden(random, radius, walls, darkness);
                if (wall != null) {
                    // Among the others, wherever: which wall is which is nothing the view depends on
                    more.add(random.nextInt(more.size() + 1), wall);
                    added++;
                }
            }

            assertThat(added).as("walls out of view added").isGreaterThan(3);
            Visibility.Sight after = Visibility.sight(OX, OY, radius, more, darkness);
            assertThat(after.polygon()).isEqualTo(before.polygon());
            assertThat(stretches(after, more)).as("the stretches of wall in view").isEqualTo(stretches(before, walls));
        }

        @ParameterizedTest
        @ValueSource(longs = {1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12})
        void darknessesOutOfViewChangeNoNumberOfThePolygon(long seed) {
            Random random = new Random(seed);
            List<Segment> walls = walls(random, 15 + random.nextInt(60));
            List<Visibility.Darkness> darkness = darknesses(random, random.nextInt(3));
            double radius = 150 + random.nextDouble() * 300;
            double[] before = Visibility.sight(OX, OY, radius, walls, darkness).polygon();

            List<Visibility.Darkness> more = new ArrayList<>(darkness);
            for (int attempt = 0; attempt < 3000 && more.size() < darkness.size() + 6; attempt++) {
                double x = OX + (random.nextDouble() - 0.5) * 3 * radius;
                double y = OY + (random.nextDouble() - 0.5) * 3 * radius;
                Visibility.Darkness area = darkness(x, y, 5 + random.nextDouble() * 40, 5 + random.nextDouble() * 40,
                        1 + random.nextDouble() * 20);
                if (Polygon.edges(area.outline()).stream().allMatch(side -> outOfView(side, radius, walls, darkness))) {
                    more.add(random.nextInt(more.size() + 1), area);
                }
            }

            assertThat(more.size()).as("darknesses out of view added").isGreaterThan(darkness.size() + 1);
            assertThat(Visibility.sight(OX, OY, radius, walls, more).polygon()).isEqualTo(before);
        }

        @Test
        void aWallThatEndsOnTheBackOfAWallInView_changesNothing() {
            Segment across = new Segment(300, 400, 700, 400);
            double[] before = Visibility.sight(OX, OY, 300, List.of(across)).polygon();

            // From the back of it straight away, to one side, and to where the wall in view ends
            for (Segment behind : List.of(new Segment(500, 400, 500, 300), new Segment(450, 400, 380, 310),
                    new Segment(700, 400, 640, 320), new Segment(300, 400, 340, 330))) {
                assertThat(Visibility.sight(OX, OY, 300, List.of(across, behind)).polygon())
                        .as("with %s behind", behind).isEqualTo(before);
                assertThat(Visibility.sight(OX, OY, 300, List.of(behind, across)).polygon())
                        .as("with %s behind, first of the two", behind).isEqualTo(before);
            }
        }

        @Test
        void whatAWallIsLikeBeyondTheRadius_changesNothing() {
            // In the open, 280 away from an origin that sees 210: no corner at it
            double[] open = Visibility.sight(OX, OY, 210, List.of()).polygon();
            assertThat(Visibility.sight(OX, OY, 210, List.of(new Segment(430, 220, 560, 240))).polygon())
                    .isEqualTo(open);

            // A wall out of the circle to the right, however far it goes on, and whatever stands beyond it
            double[] shorter = Visibility.sight(OX, OY, 210, List.of(new Segment(450, 400, 800, 400))).polygon();
            double[] longer = Visibility.sight(OX, OY, 210, List.of(new Segment(450, 400, 1300, 400),
                    new Segment(720, 380, 720, 520))).polygon();
            assertThat(longer).isEqualTo(shorter);
        }

        @Test
        void whatLiesFurtherIntoADarknessThanTheViewGoes_changesNothing() {
            // The view goes 30 into it; its far side, a wall and a darkness beyond that, and a wall's end straight to
            // the right of the origin (one of the directions the view into a darkness is followed in)
            Visibility.Darkness dark = darkness(560, 380, 180, 240, 30);
            double[] before = Visibility.sight(OX, OY, 220, List.of(), List.of(dark)).polygon();

            assertThat(Visibility.sight(OX, OY, 220, List.of(new Segment(640, 430, 690, 470)), List.of(dark)).polygon())
                    .as("a wall in it").isEqualTo(before);
            assertThat(Visibility.sight(OX, OY, 220, List.of(new Segment(650, 500, 650, 560)), List.of(dark)).polygon())
                    .as("a wall in it with an end straight to the right").isEqualTo(before);
            assertThat(Visibility.sight(OX, OY, 220, List.of(), List.of(dark, darkness(640, 440, 40, 40, 10)))
                    .polygon()).as("a darkness in it").isEqualTo(before);
            assertThat(Visibility.sight(OX, OY, 220, List.of(), List.of(darkness(560, 380, 400, 240, 30))).polygon())
                    .as("its far side further away").isEqualTo(before);
        }

        @Test
        void wallsThatMeetAtACornerInView_giveItOneCorner() {
            // The corner of a room seen from inside it: two walls end there, each of them in view
            double[] one = Visibility.sight(OX, OY, 300, List.of(new Segment(300, 400, 600, 400),
                    new Segment(600, 400, 600, 700))).polygon();
            // And a third from the same corner, behind the two
            double[] more = Visibility.sight(OX, OY, 300, List.of(new Segment(300, 400, 600, 400),
                    new Segment(600, 400, 600, 700), new Segment(600, 400, 680, 330))).polygon();

            assertThat(more).isEqualTo(one);
        }

        @Test
        void theCornerOfARoom_isOnePoint_whetherItsWallsEndThereOrGoOnBehindEachOther() {
            // Seen from inside the room, from the middle of a square: the corner at (420, 420)
            List<Segment> ends = List.of(new Segment(280, 420, 420, 420), new Segment(420, 280, 420, 420));
            List<Segment> goOn = List.of(new Segment(280, 420, 560, 420), new Segment(420, 280, 420, 560));
            // A third wall from the corner, away from the origin: behind both
            List<Segment> more = List.of(new Segment(280, 420, 560, 420), new Segment(420, 280, 420, 560),
                    new Segment(420, 420, 490, 490));

            double[] polygon = Visibility.sight(385, 385, 280, ends).polygon();

            int atTheCorner = 0;
            for (int i = 0; i < polygon.length; i += 2) {
                atTheCorner += Math.hypot(polygon[i] - 420, polygon[i + 1] - 420) < 1 ? 1 : 0;
            }
            assertThat(atTheCorner).isEqualTo(1);
            assertThat(Visibility.sight(385, 385, 280, goOn).polygon()).as("walls that go on").isEqualTo(polygon);
            assertThat(Visibility.sight(385, 385, 280, more).polygon()).as("a third wall behind").isEqualTo(polygon);
        }

        @Test
        void aWallInTwoPieces_isTheSameViewAsInOne() {
            // A door in a wall is a piece of its own: where it begins and ends is nothing the view turns at
            double[] one = Visibility.sight(OX, OY, 300, List.of(new Segment(300, 400, 700, 400))).polygon();

            assertThat(Visibility.sight(OX, OY, 300, List.of(new Segment(300, 400, 470, 400),
                    new Segment(470, 400, 540, 400), new Segment(540, 400, 700, 400))).polygon()).isEqualTo(one);
        }

        @Test
        void aWallBehindWallsThatCrossStraightLeftOfTheOrigin_changesNothing() {
            // The crossing at (266.67, 500) lies between the last direction and the first, all the way round
            List<Segment> cross = List.of(new Segment(300, 440, 200, 620), new Segment(300, 560, 200, 380));
            Visibility.Sight before = Visibility.sight(OX, OY, 400, cross);

            Visibility.Sight after = Visibility.sight(OX, OY, 400, List.of(cross.get(0), cross.get(1),
                    new Segment(150, 520, 120, 540)));

            assertThat(after.polygon()).isEqualTo(before.polygon());
            assertThat(after.glimpses()).isEqualTo(before.glimpses());
            assertThat(Polygon.contains(before.polygon(), 290, 500)).as("up to the crossing is in view").isTrue();
            assertThat(Polygon.contains(before.polygon(), 260, 500)).isFalse();
        }

        /** Walls on the grid of 70 seen from the middle of a square, and a wall behind them: {x, y, radius}. */
        private static void sameWith(double[] from, List<Segment> walls, Segment behind) {
            assertThat(outOfView(behind, from[0], from[1], from[2], walls, List.of())).as("out of view").isTrue();
            Visibility.Sight before = Visibility.sight(from[0], from[1], from[2], walls);
            List<Segment> more = new ArrayList<>(walls);
            more.add(behind);

            Visibility.Sight after = Visibility.sight(from[0], from[1], from[2], more);

            assertThat(after.polygon()).isEqualTo(before.polygon());
            assertThat(after.glimpses()).isEqualTo(before.glimpses());
        }

        @Test
        void aWallBehindAWall_whoseEndLiesInTheDirectionsOfACrossingInView_changesNothing() {
            // Its end between straight left of the origin and where two walls cross
            sameWith(new double[]{875, 455, 280},
                    List.of(new Segment(840, 455, 875, 420), new Segment(630, 0, 910, 560)),
                    new Segment(770, 420, 770, 630));
            // Its end between the last corner of the view and the first
            sameWith(new double[]{595, 455, 490},
                    List.of(new Segment(280, 385, 840, 665), new Segment(420, 420, 560, 560),
                            new Segment(560, 490, 560, 700)),
                    new Segment(420, 490, 350, 630));
            sameWith(new double[]{315, 175, 700},
                    List.of(new Segment(0, 105, 175, 280), new Segment(70, 140, -280, 840)),
                    new Segment(0, 140, 0, 350));
            sameWith(new double[]{595, 315, 490},
                    List.of(new Segment(280, 350, 490, 140), new Segment(140, 140, 560, 350)),
                    new Segment(70, 140, 350, 420));
        }

        @Test
        void aWallBehindWallsDrawnOverEachOther_changesNothing() {
            // Two walls on one line, crossed by a third at (350, 0): whichever of the two the corner is worked out
            // from, it is the same number
            sameWith(new double[]{245, 385, 700},
                    List.of(new Segment(70, 140, 630, -140), new Segment(280, 70, 490, -140),
                            new Segment(280, 70, 630, -280)),
                    new Segment(70, 70, 350, -70));
        }

        @Test
        void howFarAWallGoesOnOutOfView_changesNothing() {
            // From the board's left edge behind a wall in view, ending 1, 2, 3 ... squares behind it
            double[] behind = null;
            for (int squares = 1; squares <= 12; squares++) {
                double far = 280 + 70 * squares;
                double[] polygon = Visibility.sight(175, 245, 280, List.of(new Segment(280, 0, 280, 420),
                        new Segment(0, 140, far, 140 + far / 4))).polygon();
                behind = behind == null ? polygon : behind;
                assertThat(polygon).as("%d squares behind", squares).isEqualTo(behind);
            }
            // Along the board's top edge out of the circle, 7, 8, 9 ... squares long
            double[] beyond = null;
            for (int squares = 7; squares <= 30; squares++) {
                double[] polygon = Visibility.sight(175, 175, 280, List.of(new Segment(0, 0, 70 * squares, 0),
                        new Segment(0, 0, 0, 70 * squares))).polygon();
                beyond = beyond == null ? polygon : beyond;
                assertThat(polygon).as("%d squares long", squares).isEqualTo(beyond);
                for (double number : polygon) {
                    // Zero is one number: never the one with a minus sign, which is other bytes
                    assertThat(Double.doubleToRawLongBits(number)).isNotEqualTo(Double.doubleToRawLongBits(-0.0));
                }
            }
        }

        @Test
        void onAWall_nothingIsSeen_whateverCrossesThatWall() {
            // A wall through the middle of the PC's square, slanting and along the squares: no side to look from
            for (Segment under : List.of(new Segment(280, 280, 700, 700), new Segment(385, 100, 385, 700),
                    new Segment(100, 385, 700, 385))) {
                Visibility.Sight alone = Visibility.sight(385, 385, 420, List.of(under));
                Visibility.Sight crossed = Visibility.sight(385, 385, 420, List.of(under,
                        new Segment(560, 630, 630, 560), new Segment(350, 595, 420, 595), new Segment(595, 350, 595, 420)));

                assertThat(alone.polygon()).as("on %s", under).isEmpty();
                assertThat(crossed.polygon()).as("on %s, with walls across it", under).isEmpty();
                assertThat(crossed.glimpses()).isEmpty();
            }
        }

        @ParameterizedTest
        @ValueSource(doubles = {0, 70, 140})
        void aDarknessBehindAWall_drawnToTheLineOfTheWall_changesNothing(double depth) {
            // The wall along y = 420, seen from below; the darkness two squares by two right behind its middle
            Segment wall = new Segment(315, 420, 735, 420);

            Visibility.Sight without = Visibility.sight(525, 525, 280, List.of(wall), List.of());
            Visibility.Sight with = Visibility.sight(525, 525, 280, List.of(wall),
                    List.of(darkness(455, 280, 140, 140, depth)));

            assertThat(with.polygon()).isEqualTo(without.polygon());
            assertThat(with.glimpses()).isEqualTo(without.glimpses());
        }

        @Test
        void fromTheEdgeOfADarkness_aDarknessBehindAWallChangesNothing() {
            // The PC on the right edge of a darkness; up to the right a wall, and a darkness wholly behind it
            Visibility.Darkness beside = darkness(490, 560, 210, 280, 70);
            Segment wall = new Segment(735, 630, 945, 630);

            Visibility.Sight without = Visibility.sight(700, 700, 560, List.of(wall), List.of(beside));
            Visibility.Sight with = Visibility.sight(700, 700, 560, List.of(wall),
                    List.of(beside, darkness(910, 420, 140, 140, 70)));

            assertThat(with.polygon()).isNotEmpty().isEqualTo(without.polygon());
            assertThat(with.glimpses()).isEqualTo(without.glimpses());
        }

        @Test
        void howFarAWallGoesOnInADarkness_changesNothing() {
            // Into a darkness nothing is seen into, and into one seen a square into: ending 2, 3, 4 ... squares in
            for (double depth : new double[]{0, 70}) {
                Visibility.Darkness dark = darkness(700, 0, 700, 700, depth);
                double[] first = null;
                double seen = 0;
                for (int squares = 2; squares <= 9; squares++) {
                    double far = 700 + 70 * squares;
                    Segment wall = new Segment(490, 210, far, 210 + (far - 490) / 5);
                    Visibility.Sight sight = Visibility.sight(385, 315, 840, List.of(wall), List.of(dark));
                    assertThat(sight.glimpses()).hasSize(1);
                    double length = sight.glimpses().getFirst().to() * wall.length();
                    if (first == null) {
                        first = sight.polygon();
                        seen = length;
                    }
                    assertThat(sight.polygon()).as("%d squares in, seen %s into", squares, depth).isEqualTo(first);
                    assertThat(length).as("%d squares in, seen %s into", squares, depth).isCloseTo(seen, within(1e-6));
                }
                assertThat(seen).as("seen %s into", depth).isGreaterThan(214);
            }
        }

        @Test
        void aDarknessTheViewEndsInBetweenTwoOfItsDirections_cutsNoMoreOfTheViewThanItHides() {
            // 4 by 7 squares, seen 8 squares into, from where the longest way through it is hardly more: the view
            // ends in it by its near corner alone
            Visibility.Darkness dark = darkness(0, 0, 280, 490, 560);
            double ox = 280 + 9.5 * 70;
            double oy = 490 + 16.5 * 70;

            double[] every = Visibility.sight(ox, oy, 2100, List.of(), List.of(dark), true).polygon();
            double[] polygon = Visibility.sight(ox, oy, 2100, List.of(), List.of(dark)).polygon();

            assertThat(area(polygon)).isCloseTo(area(every), within(0.01 * area(every)));
        }
    }

    @Nested
    class AsItIsSent {

        private static final UUID SESSION = UUID.randomUUID();
        private static final UUID MAP = UUID.randomUUID();

        private static WallDto wall(double x1, double y1, double x2, double y2) {
            return WallDto.from(new Wall(SESSION, MAP, x1, y1, x2, y2, WallKind.WALL));
        }

        private static FogCalculator.Seen seen(double x, double y, double squares, List<WallDto> walls,
                                               List<MapObjectDto> objects, List<Lamp> lamps) {
            return FogCalculator.see(walls, objects, List.of(new FogCalculator.Eye(x, y, squares, 0)), lamps,
                    FogGrid.empty(0, 0, 1400, 1400), SeenWalls.none());
        }

        @Test
        void theFieldsOfVisionSentAreTheSameBytes_withWallsThePcsDoNotSee() {
            List<WallDto> inView = List.of(wall(200, 400, 800, 400));
            // Behind that wall, beyond the 4 squares the PC sees, and both
            List<WallDto> more = List.of(wall(200, 400, 800, 400), wall(480, 300, 530, 280), wall(430, 180, 560, 200),
                    wall(100, 700, 100, 900));

            for (double[] spot : new double[][]{{500, 500}, {440, 520}, {570, 490}}) {
                FogCalculator.Seen seen = seen(spot[0], spot[1], 4, more, List.of(), null);

                assertThat(seen.sight()).as("from %s, %s", spot[0], spot[1])
                        .isEqualTo(seen(spot[0], spot[1], 4, inView, List.of(), null).sight());
            }
        }

        @Test
        void theFieldsOfVisionSentAreTheSameBytes_withAWallBeyondWhereTheViewEndsInADarkness() {
            // 6 by 3 squares with its middle at 500, 330: the PCs see one square into it
            MapObject dark = new MapObject(SESSION, MAP, "Darkness", null, 500, 330, 6, 3, 0);
            dark.setVisionLimit(1);
            List<MapObjectDto> objects = List.of(MapObjectDto.from(dark));

            for (double[] spot : new double[][]{{500, 500}, {440, 520}, {570, 490}}) {
                FogCalculator.Seen seen = seen(spot[0], spot[1], 6, List.of(wall(480, 180, 530, 160)), objects, null);

                assertThat(seen.sight()).as("from %s, %s", spot[0], spot[1])
                        .isEqualTo(seen(spot[0], spot[1], 6, List.of(), objects, null).sight());
            }
        }

        @Test
        void whatIsSeenByALampsLightIsTheSameBytes_withWallsThePcsDoNotSee() {
            List<Lamp> lamps = List.of(new Lamp(520, 480, 210, true));
            List<WallDto> inView = List.of(wall(200, 400, 800, 400));
            List<WallDto> more = List.of(wall(200, 400, 800, 400), wall(480, 300, 530, 280), wall(430, 120, 560, 140));

            FogCalculator.Seen seen = seen(500, 500, 6, more, List.of(), lamps);

            assertThat(seen.litSight()).isNotNull().isEqualTo(seen(500, 500, 6, inView, List.of(), lamps).litSight());
            assertThat(FogCalculator.shine(more, List.of(), lamps).getFirst().polygon())
                    .isEqualTo(FogCalculator.shine(inView, List.of(), lamps).getFirst().polygon());
        }
        @Test
        void theFieldsOfVisionSentAreTheSameBytes_whereWallsGoOnBehindACornerOfARoom() {
            List<WallDto> ends = List.of(wall(280, 420, 420, 420), wall(420, 280, 420, 420));
            List<WallDto> goOn = List.of(wall(280, 420, 560, 420), wall(420, 280, 420, 560), wall(420, 420, 490, 490));

            assertThat(seen(385, 385, 4, goOn, List.of(), null).sight())
                    .isEqualTo(seen(385, 385, 4, ends, List.of(), null).sight());
        }

        @Test
        void whatIsSeenByALampsLightIsTheSameBytes_withAWallThatStandsInTheDark() {
            // The PC sees 12 squares; a lamp beside it lights a square and a half around itself
            List<Lamp> lamps = List.of(new Lamp(490, 525, 105, true));
            // 5 squares to the right of the PC, nothing between them: but far beyond the light
            List<WallDto> dark = List.of(wall(875, 455, 875, 490));
            FogGrid with = FogGrid.empty(0, 0, 1400, 1400);
            FogGrid without = FogGrid.empty(0, 0, 1400, 1400);
            SeenWalls seenWalls = SeenWalls.none();
            List<FogCalculator.Eye> eyes = List.of(new FogCalculator.Eye(525, 525, 12, 0));

            FogCalculator.Seen seen = FogCalculator.see(dark, List.of(), eyes, lamps, with, seenWalls);

            assertThat(seen.litSight()).isNotNull().isEqualTo(
                    FogCalculator.see(List.of(), List.of(), eyes, lamps, without, SeenWalls.none()).litSight());
            assertThat(with.toBytes()).isEqualTo(without.toBytes());
            assertThat(seenWalls.toBytes()).isEmpty();
        }

        @Test
        void aLampsGlowAsThePlayersGetItIsTheSameNumbers_withAWallItShinesOnWhereTheyHaveNotBeen() {
            // A lamp that shines 6 squares; the players have explored the two squares left of it only
            FogGrid explored = FogGrid.empty(0, 0, 1400, 1400);
            explored.addPolygon(new double[]{560, 490, 700, 490, 700, 560, 560, 560}, 630, 525, 200);
            List<Lamp> lamps = List.of(new Lamp(700, 525, 420, true));
            // Three squares to the right of the lamp: lit, but where the players have never looked
            List<WallDto> unexplored = List.of(wall(910, 455, 910, 490));

            FogCalculator.Shine with = FogCalculator.shine(unexplored, List.of(), lamps).getFirst();
            FogCalculator.Shine without = FogCalculator.shine(List.of(), List.of(), lamps).getFirst();

            assertThat(Reach.cut(with.polygon(), with.faces(), 700, 525, 420, explored)).isNotEmpty()
                    .isEqualTo(Reach.cut(without.polygon(), without.faces(), 700, 525, 420, explored));
        }
        @Test
        void whatIsSeenByALampsLightIsTheSameBytes_withAnEndOfAWallInTheDarkInLineWithOneInTheLight() {
            // The PC carries a light of one square. The end of the first wall is in it; an end of the second lies
            // five squares further away, in the dark, a hundred thousandth of a degree beside the first one's
            WallDto lit = wall(806.5099644721944, 772.4205662915623, 791.2845935305244, 798.6553887175711);
            WallDto dark = wall(873.7188025164186, 359.43556625350715, 824.2836170366332, 388.972106229176);
            List<Lamp> lamps = List.of(new Lamp(805, 805, 70, true));
            List<FogCalculator.Eye> eyes = List.of(new FogCalculator.Eye(805, 805, 12, 0));

            byte[] seen = FogCalculator.see(List.of(lit, dark), List.of(), eyes, lamps,
                    FogGrid.empty(0, 0, 1540, 1540), SeenWalls.none()).litSight();

            assertThat(seen).isNotNull().isEqualTo(FogCalculator.see(List.of(lit), List.of(), eyes, lamps,
                    FogGrid.empty(0, 0, 1540, 1540), SeenWalls.none()).litSight());
        }

        /**
         * Walls by a spot, short ones and ones that go on far beyond it, none through any of {@code clear} (x, y,
         * ...); with their ends on the half squares of the grid when {@code grid} says so.
         */
        private static List<Segment> wallsBy(Random random, double x, double y, double within, boolean grid,
                                             double... clear) {
            List<Segment> walls = new ArrayList<>();
            for (int i = random.nextInt(7); i > 0; i--) {
                double direction = random.nextDouble() * 2 * Math.PI;
                double distance = 10 + random.nextDouble() * within;
                double size = random.nextBoolean() ? 1400 : 90;
                add(walls, wall(random, x + distance * Math.cos(direction), y + distance * Math.sin(direction), size,
                        grid), clear);
            }
            return walls;
        }

        /** Walls no nearer than {@code beyond} to a spot, and none through any of {@code clear}. */
        private static List<Segment> wallsFarFrom(Random random, double x, double y, double beyond, boolean grid,
                                                  double... clear) {
            List<Segment> walls = new ArrayList<>();
            for (int i = 1 + random.nextInt(8); i > 0; i--) {
                double direction = random.nextDouble() * 2 * Math.PI;
                double distance = beyond + 10 + random.nextDouble() * 500;
                Segment wall = wall(random, x + distance * Math.cos(direction), y + distance * Math.sin(direction),
                        160, grid);
                if (wall.distanceTo(x, y) >= beyond) {
                    add(walls, wall, clear);
                }
            }
            return walls;
        }

        private static Segment wall(Random random, double x, double y, double size, boolean grid) {
            double x2 = x + (random.nextDouble() - 0.5) * size;
            double y2 = y + (random.nextDouble() - 0.5) * size;
            return grid ? new Segment(35 * Math.rint(x / 35), 35 * Math.rint(y / 35), 35 * Math.rint(x2 / 35),
                    35 * Math.rint(y2 / 35)) : new Segment(x, y, x2, y2);
        }

        private static void add(List<Segment> walls, Segment wall, double... clear) {
            boolean through = false;
            for (int i = 0; i < clear.length; i += 2) {
                through |= wall.distanceTo(clear[i], clear[i + 1]) < 1;
            }
            if (wall.length() >= 2 && !through) {
                walls.add(wall);
            }
        }

        /** On every second map, up to two darkness areas no nearer than {@code beyond} to a spot. */
        private static List<MapObjectDto> darknessFarFrom(Random random, double x, double y, double beyond,
                                                          boolean grid) {
            List<MapObjectDto> areas = new ArrayList<>();
            for (int i = random.nextInt(2) * (1 + random.nextInt(2)); i > 0; i--) {
                int width = 1 + random.nextInt(6);
                int height = 1 + random.nextInt(6);
                double direction = random.nextDouble() * 2 * Math.PI;
                double distance = beyond + 10 + 35 * Math.hypot(width, height) + random.nextDouble() * 400;
                double cx = x + distance * Math.cos(direction);
                double cy = y + distance * Math.sin(direction);
                MapObject dark = new MapObject(SESSION, MAP, "Darkness", null, grid ? 35 * Math.rint(cx / 35) : cx,
                        grid ? 35 * Math.rint(cy / 35) : cy, width, height, grid ? 0 : 15 * random.nextInt(4));
                dark.setVisionLimit(random.nextInt(4));
                areas.add(MapObjectDto.from(dark));
            }
            return areas;
        }

        private static List<WallDto> dtos(List<Segment> walls) {
            return walls.stream().map(wall -> wall(wall.x1(), wall.y1(), wall.x2(), wall.y2())).toList();
        }

        /** The walls with the others among them, wherever: which wall is which is nothing the view depends on. */
        private static List<Segment> among(Random random, List<Segment> walls, List<Segment> others) {
            List<Segment> all = new ArrayList<>(walls);
            for (Segment other : others) {
                all.add(random.nextInt(all.size() + 1), other);
            }
            return all;
        }

        @ParameterizedTest
        @ValueSource(longs = {1, 2, 3, 4, 5, 6, 7, 8})
        void whatIsSeenByALampsLightIsTheSameBytes_whateverStandsFarFromTheLight(long seed) {
            Random random = new Random(seed);
            int compared = 0;
            for (int map = 0; map < 120; map++) {
                // A lamp and a PC by it or on it, in the middle of squares or anywhere
                boolean grid = random.nextBoolean();
                double lx = grid ? 665 + 70 * random.nextInt(3) : 600 + random.nextDouble() * 300;
                double ly = grid ? 665 + 70 * random.nextInt(3) : 600 + random.nextDouble() * 300;
                double light = grid ? 70 * (1 + random.nextInt(3)) : 50 + random.nextDouble() * 200;
                double away = random.nextInt(3) == 0 ? 0 : random.nextDouble() * (light + 60);
                double turn = random.nextDouble() * 2 * Math.PI;
                double ox = lx + (grid ? 70 * Math.rint(away * Math.cos(turn) / 70) : away * Math.cos(turn));
                double oy = ly + (grid ? 70 * Math.rint(away * Math.sin(turn) / 70) : away * Math.sin(turn));
                List<Segment> lit = wallsBy(random, lx, ly, light, grid, ox, oy);
                // More than the light's reach and what is told beyond a lit cell away from it
                List<Segment> dark = wallsFarFrom(random, lx, ly, light + 160, grid, ox, oy);
                // Darkness areas out there too, with and without those walls: the walls may end in them
                List<MapObjectDto> areas = darknessFarFrom(new Random(31 * seed + map), lx, ly, light + 160, grid);
                List<Lamp> lamps = List.of(new Lamp(lx, ly, light, true));
                List<FogCalculator.Eye> eyes = List.of(new FogCalculator.Eye(ox, oy, 12, 0));
                FogGrid with = FogGrid.empty(0, 0, 1540, 1540);
                FogGrid without = FogGrid.empty(0, 0, 1540, 1540);

                byte[] seen = FogCalculator.see(dtos(among(random, lit, dark)), areas, eyes, lamps, with,
                        SeenWalls.none()).litSight();
                byte[] alone = FogCalculator.see(dtos(lit), areas, eyes, lamps, without, SeenWalls.none())
                        .litSight();

                // A wall in the dark between the PC and the light hides lit ground: that is seen, and told
                if (Arrays.equals(with.toBytes(), without.toBytes())) {
                    compared++;
                    assertThat(seen).as("map %d", map).isEqualTo(alone);
                }
            }
            assertThat(compared).isGreaterThan(100);
        }

        @ParameterizedTest
        @ValueSource(longs = {1, 2, 3, 4, 5, 6, 7, 8})
        void aLampsGlowAsThePlayersGetItIsTheSameNumbers_whateverStandsFarFromWhereTheyHaveBeen(long seed) {
            Random random = new Random(seed);
            for (int map = 0; map < 120; map++) {
                boolean grid = random.nextBoolean();
                double lx = grid ? 665 + 70 * random.nextInt(3) : 600 + random.nextDouble() * 300;
                double ly = grid ? 665 + 70 * random.nextInt(3) : 600 + random.nextDouble() * 300;
                double light = 210 + random.nextDouble() * 400;
                // What is explored: what was seen from a spot by the lamp, so far
                double away = random.nextDouble() * 200;
                double turn = random.nextDouble() * 2 * Math.PI;
                double ex = lx + away * Math.cos(turn);
                double ey = ly + away * Math.sin(turn);
                double been = 40 + random.nextDouble() * 150;
                List<Segment> known = wallsBy(random, ex, ey, been, grid, lx, ly, ex, ey);
                List<Segment> unknown = wallsFarFrom(random, ex, ey, been + 160, grid, lx, ly);
                FogGrid explored = FogGrid.empty(0, 0, 1540, 1540);
                explored.addPolygon(Visibility.polygon(ex, ey, been, known), ex, ey, been);
                List<Lamp> lamps = List.of(new Lamp(lx, ly, light, true));

                FogCalculator.Shine with = FogCalculator.shine(dtos(among(random, known, unknown)), List.of(), lamps)
                        .getFirst();
                FogCalculator.Shine without = FogCalculator.shine(dtos(known), List.of(), lamps).getFirst();

                assertThat(Reach.cut(with.polygon(), with.faces(), lx, ly, light, explored)).as("map %d", map)
                        .isEqualTo(Reach.cut(without.polygon(), without.faces(), lx, ly, light, explored));
            }
        }
    }
}
