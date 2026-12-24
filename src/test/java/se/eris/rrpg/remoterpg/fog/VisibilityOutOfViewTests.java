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
                assertThat(offOutline(polygon, every[i], every[i + 1])).as("ray %d", i / 2).isLessThan(1e-6);
            }
            assertThat(polygon.length).isLessThan(every.length);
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

            assertThat(offOutline(polygon, 500, 360)).isLessThan(1e-9);
            boolean corner = false;
            for (int i = 0; i < polygon.length; i += 2) {
                corner |= Math.hypot(polygon[i] - 500, polygon[i + 1] - 360) < 1e-9;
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
                        .isCloseTo(100 / Math.cos(Math.toRadians(4.5)), within(1e-9));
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
                corner |= Math.hypot(polygon[i] - leaves, polygon[i + 1] - 400) < 1e-6;
                assertThat(Math.abs(polygon[i + 1] - 400) < 1e-6 && polygon[i] > leaves + 1e-6)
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
            int steps = (int) Math.ceil(wall.length() / 0.2);
            for (int step = 0; step <= steps; step++) {
                double[] point = wall.pointAt((double) step / Math.max(1, steps));
                if (inView(OX, OY, radius, walls, darkness, point[0], point[1], 1)) {
                    return false;
                }
            }
            return true;
        }

        @ParameterizedTest
        @ValueSource(longs = {1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24})
        void wallsOutOfViewChangeNoNumberOfThePolygon(long seed) {
            Random random = new Random(seed);
            List<Segment> walls = seed % 3 == 0 ? rooms(random) : walls(random, 15 + random.nextInt(60));
            List<Visibility.Darkness> darkness = seed % 2 == 0 ? darknesses(random, 1 + random.nextInt(4)) : List.of();
            double radius = 150 + random.nextDouble() * 300;
            double[] before = Visibility.sight(OX, OY, radius, walls, darkness).polygon();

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
            assertThat(Visibility.sight(OX, OY, radius, more, darkness).polygon()).isEqualTo(before);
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
            assertThat(longer.length).isEqualTo(shorter.length);
            for (int i = 0; i < longer.length; i++) {
                assertThat(longer[i]).as("number %d", i).isCloseTo(shorter[i], within(1e-9));
            }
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
            assertThat(FogCalculator.shine(more, List.of(), lamps).getFirst())
                    .isEqualTo(FogCalculator.shine(inView, List.of(), lamps).getFirst());
        }
    }
}
