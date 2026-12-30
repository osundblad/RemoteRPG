package se.eris.rrpg.remoterpg.fog;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import se.eris.rrpg.remoterpg.TestTags;

import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Random;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;

@Tag(TestTags.SLOW)
class VisibilityTests {

    @Test
    void openFieldIsVisibleInTheWholeRadius() {
        FogGrid grid = FogGrid.empty(0, 0, 1000, 1000);
        double[] polygon = Visibility.polygon(500, 500, 200, List.of());
        grid.addPolygon(polygon, 500, 500, 200);

        assertThat(grid.at(500, 500)).isTrue();
        assertThat(grid.at(650, 500)).isTrue();
        assertThat(grid.at(500, 360)).isTrue();
        assertThat(grid.at(500, 250)).isFalse(); // beyond the radius
        assertThat(grid.at(660, 660)).isFalse(); // inside the box but outside the circle
    }

    /** A view that reaches no distance sees nothing: no polygon (rather than one of infinite or undefined corners). */
    @ParameterizedTest
    @ValueSource(doubles = {0, -70})
    void aViewOfNoRadiusIsEmpty(double radius) {
        Visibility.Sight sight = Visibility.sight(500, 500, radius, List.of(new Segment(600, 400, 600, 600)),
                List.of(new Visibility.Darkness(new double[]{400, 400, 450, 400, 450, 450}, 10)));

        assertThat(sight.polygon()).isEmpty();
        assertThat(sight.glimpses()).isEmpty();
    }

    /** Among many walls, whole blocks of rays are not tried against those behind: the view must end where it did. */
    @ParameterizedTest
    @ValueSource(longs = {1, 2, 3, 4, 5, 6})
    void amongManyWallsTheViewEndsAtTheNearestOne(long seed) {
        Random random = new Random(seed);
        List<Segment> walls = seed % 2 == 0 ? wallsSideBySide(random) : wallsAllOver(random);
        double[] polygon = Visibility.polygon(1000, 1000, 1000, walls);

        for (int i = 0; i < 2000; i++) {
            double angle = random.nextDouble() * 2 * Math.PI;
            double nearest = 1000;
            for (Segment wall : walls) {
                nearest = Math.min(nearest, along(angle, wall));
            }
            double before = nearest * 0.999 - 0.1;
            assertThat(before <= 0 || Polygon.contains(polygon, 1000 + before * Math.cos(angle),
                    1000 + before * Math.sin(angle))).as("in front of the nearest wall at %f", angle).isTrue();
            if (nearest < 1000) {
                double behind = nearest * 1.001 + 0.1;
                assertThat(Polygon.contains(polygon, 1000 + behind * Math.cos(angle),
                        1000 + behind * Math.sin(angle))).as("behind the nearest wall at %f", angle).isFalse();
            }
        }
    }

    /** The second is nearer, so it is tried first, but where both are as near the first drawn is the one in view. */
    @Test
    void ofTwoWallsOnTopOfEachOtherTheFirstIsSeen() {
        List<Segment> walls = List.of(new Segment(600, 550, 600, 750), new Segment(600, 450, 600, 650));

        List<Visibility.Glimpse> glimpses = Visibility.sight(500, 500, 400, walls, List.of()).glimpses();

        assertThat(glimpses.stream().filter(g -> g.wall() == 0).mapToDouble(Visibility.Glimpse::from).min())
                .hasValueCloseTo(0.0, within(0.01));
        assertThat(glimpses.stream().filter(g -> g.wall() == 1).mapToDouble(Visibility.Glimpse::to).max())
                .hasValueCloseTo(0.5, within(0.01));
    }

    /** Long walls next to each other on both sides of (1000, 1000), most of them behind others. */
    private static List<Segment> wallsSideBySide(Random random) {
        return IntStream.range(0, 800).mapToObj(i -> {
            double x = 1000 + (i % 2 == 0 ? 1 : -1) * (30 + i);
            double y = 1000 + (random.nextDouble() - 0.5) * 900;
            double half = 20 + random.nextDouble() * 300;
            return new Segment(x, y - half, x, y + half);
        }).toList();
    }

    /** Short walls in every direction, each in a square of its own, none near (1000, 1000). */
    private static List<Segment> wallsAllOver(Random random) {
        return IntStream.range(0, 40 * 40).filter(i -> Math.hypot(i % 40 - 19.5, i / 40 - 19.5) > 2).mapToObj(i -> {
            double x = 25 + 50 * (i % 40);
            double y = 25 + 50 * (i / 40);
            double angle = random.nextDouble() * Math.PI;
            double half = 5 + random.nextDouble() * 18;
            return new Segment(x - half * Math.cos(angle), y - half * Math.sin(angle),
                    x + half * Math.cos(angle), y + half * Math.sin(angle));
        }).toList();
    }

    /** How far from (1000, 1000) the wall is in the direction; infinitely far when it is not that way. */
    private static double along(double angle, Segment wall) {
        double dx = Math.cos(angle);
        double dy = Math.sin(angle);
        double sx = wall.x2() - wall.x1();
        double sy = wall.y2() - wall.y1();
        double px = wall.x1() - 1000;
        double py = wall.y1() - 1000;
        double turn = dx * sy - dy * sx;
        double away = (px * sy - py * sx) / turn;
        double at = (px * dy - py * dx) / turn;
        return away >= 0 && at >= 0 && at <= 1 ? away : Double.POSITIVE_INFINITY;
    }

    @Test
    void aWallCastsAShadow() {
        List<Segment> wall = List.of(new Segment(600, 400, 600, 600));
        FogGrid grid = FogGrid.empty(0, 0, 1000, 1000);
        grid.addPolygon(Visibility.polygon(500, 500, 300, wall), 500, 500, 300);

        assertThat(grid.at(580, 500)).isTrue();   // in front of the wall
        assertThat(grid.at(700, 500)).isFalse();  // directly behind it
        assertThat(grid.at(700, 450)).isFalse();
        assertThat(grid.at(500, 300)).isTrue();   // around the wall's end the view is open
        assertThat(grid.at(650, 700)).isTrue();   // beyond the wall's end
    }

    @Test
    void youSeeAroundTheEndOfAWall() {
        List<Segment> wall = List.of(new Segment(600, 400, 600, 500));
        FogGrid grid = FogGrid.empty(0, 0, 1000, 1000);
        grid.addPolygon(Visibility.polygon(500, 500, 300, wall), 500, 500, 300);

        assertThat(grid.at(700, 520)).isTrue();
        assertThat(grid.at(700, 450)).isFalse();
    }

    @Test
    void aRoomKeepsTheOutsideDark() {
        List<Segment> room = List.of(
                new Segment(400, 400, 600, 400), new Segment(600, 400, 600, 600),
                new Segment(600, 600, 400, 600), new Segment(400, 600, 400, 400));
        FogGrid grid = FogGrid.empty(0, 0, 1000, 1000);
        grid.addPolygon(Visibility.polygon(500, 500, 350, room), 500, 500, 350);

        assertThat(grid.at(450, 450)).isTrue();
        assertThat(grid.at(590, 590)).isTrue();
        assertThat(grid.at(700, 500)).isFalse();
        assertThat(grid.at(500, 300)).isFalse();
    }

    @Test
    void aTokenAlwaysSeesItsOwnSquare() {
        // Standing exactly on a wall must not blind the token completely.
        List<Segment> wall = List.of(new Segment(500, 400, 500, 600));
        FogGrid grid = FogGrid.empty(0, 0, 1000, 1000);
        grid.addPolygon(Visibility.polygon(500, 500, 100, wall), 500, 500, 100);

        assertThat(grid.at(500, 500)).isTrue();
    }

    @Test
    void theWallsInFrontAreSeenButNotTheOnesBehindThem() {
        List<Segment> walls = List.of(
                new Segment(600, 400, 600, 600),  // 0: in front
                new Segment(700, 450, 700, 550),  // 1: fully in its shadow
                new Segment(400, 300, 600, 300)); // 2: also in view, above
        Visibility.Sight sight = Visibility.sight(500, 500, 300, walls);

        assertThat(seen(sight)).containsExactlyInAnyOrder(0, 2);
    }

    @Test
    void onlyThePartOfALongWallWithinTheRadiusIsSeen() {
        // 100 px above the origin, the circle of 300 px meets the wall at x = 500 +- 283.
        List<Segment> walls = List.of(new Segment(0, 400, 3000, 400));
        List<Visibility.Glimpse> glimpses = Visibility.sight(500, 500, 300, walls).glimpses();

        double from = glimpses.stream().mapToDouble(Visibility.Glimpse::from).min().orElseThrow() * 3000;
        double to = glimpses.stream().mapToDouble(Visibility.Glimpse::to).max().orElseThrow() * 3000;
        assertThat(from).isCloseTo(217, within(1.0));
        assertThat(to).isCloseTo(783, within(1.0));
    }

    @Test
    void aWallOutsideTheRadiusIsNotSeen() {
        // Within the square the rays are cast in, but beyond the circle of vision.
        List<Segment> walls = List.of(new Segment(760, 760, 790, 740));
        assertThat(Visibility.sight(500, 500, 300, walls).glimpses()).isEmpty();
    }

    @Test
    void aPassageBehindAClosedSecretDoorIsNotSeen() {
        // A room's right wall at x=600 with a secret door in it from y=450 to 550; a passage leads away to the right.
        List<Segment> walls = List.of(
                new Segment(600, 300, 600, 450),  // 0: room wall above the door
                new Segment(600, 450, 600, 550),  // 1: the closed secret door
                new Segment(600, 550, 600, 700),  // 2: room wall below the door
                new Segment(600, 450, 800, 450),  // 3: passage, upper side
                new Segment(600, 550, 800, 550)); // 4: passage, lower side
        Visibility.Sight sight = Visibility.sight(500, 500, 300, walls);

        assertThat(seen(sight)).containsExactlyInAnyOrder(0, 1, 2);
    }

    /** A wall left of the origin spans the direction where angles go from half a turn to minus half a turn. */
    @Test
    void aWallAcrossTheDirectionWhereAnglesWrapIsSeenAllAlongIt() {
        List<Segment> walls = List.of(new Segment(400, 420, 400, 580), new Segment(350, 480, 350, 520));
        Visibility.Sight sight = Visibility.sight(500, 500, 300, walls);

        assertThat(seen(sight)).containsExactly(0);
        assertThat(sight.glimpses().stream().mapToDouble(g -> g.to() - g.from()).sum()).isCloseTo(1, within(1e-3));
    }

    /** A wall right under the origin stops every line of sight, rather than those to one side of it. */
    @Test
    void standingExactlyOnAWallNothingIsSeenOnEitherSide() {
        for (Segment wall : List.of(new Segment(500, 400, 500, 600), new Segment(400, 500, 600, 500))) {
            FogGrid grid = FogGrid.empty(0, 0, 1000, 1000);
            grid.addPolygon(Visibility.polygon(500, 500, 300, List.of(wall)), 500, 500, 300);

            assertThat(grid.cardinality()).as("only the cell it stands on").isEqualTo(1);
        }
    }

    /**
     * On maps made at random, with a wall half a pixel from the origin, one straight away from it and one across the
     * direction where angles wrap: every line of sight ends at the nearest of all walls, trying every one of them.
     */
    @ParameterizedTest
    @ValueSource(longs = {1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20})
    void everyLineOfSightEndsAtTheNearestWall(long seed) {
        Random random = new Random(seed);
        double ox = 500;
        double oy = 500;
        List<Segment> walls = new ArrayList<>(List.of(new Segment(500.5, 490, 500.5, 530),
                new Segment(500, 400, 500, 300), new Segment(380, 450 + seed, 390, 550)));
        for (int i = 0; i < 40; i++) {
            walls.add(new Segment(random.nextDouble() * 1000, random.nextDouble() * 1000, random.nextDouble() * 1000,
                    random.nextDouble() * 1000));
        }
        // Where every ray ended: the polygon leaves out those that ended along a wall between two others.
        double[] polygon = Visibility.sight(ox, oy, 300, walls, List.of(), true).polygon();

        double box = 300 * 1.5;
        List<Segment> all = new ArrayList<>(walls);
        all.add(new Segment(ox - box, oy - box, ox + box, oy - box));
        all.add(new Segment(ox + box, oy - box, ox + box, oy + box));
        all.add(new Segment(ox + box, oy + box, ox - box, oy + box));
        all.add(new Segment(ox - box, oy + box, ox - box, oy - box));
        int checked = 0;
        for (int i = 0; i < polygon.length; i += 2) {
            double dx = polygon[i] - ox;
            double dy = polygon[i + 1] - oy;
            double distance = Math.hypot(dx, dy);
            if (all.stream().noneMatch(wall -> towardsAnEnd(wall, ox, oy, dx, dy))) {
                double nearest = all.stream().mapToDouble(wall -> distanceAlong(wall, ox, oy, dx / distance, dy / distance))
                        .min().orElseThrow();
                assertThat(distance).isCloseTo(nearest, within(0.01));
                checked++;
            }
        }
        assertThat(checked).isGreaterThan(100);
    }

    /** Whether the direction is all but straight towards an end of the wall, where rounding decides if the wall is met. */
    private static boolean towardsAnEnd(Segment wall, double ox, double oy, double dx, double dy) {
        double direction = Math.atan2(dy, dx);
        return Math.abs(direction - Math.atan2(wall.y1() - oy, wall.x1() - ox)) < 1e-6
                || Math.abs(direction - Math.atan2(wall.y2() - oy, wall.x2() - ox)) < 1e-6;
    }

    /** How far off the wall is in the direction (of length 1), or infinity when it isn't there. */
    private static double distanceAlong(Segment wall, double ox, double oy, double dx, double dy) {
        // Turned so that the direction is the x axis.
        double ax = (wall.x1() - ox) * dx + (wall.y1() - oy) * dy;
        double ay = (wall.y1() - oy) * dx - (wall.x1() - ox) * dy;
        double bx = (wall.x2() - ox) * dx + (wall.y2() - oy) * dy;
        double by = (wall.y2() - oy) * dx - (wall.x2() - ox) * dy;
        if (ay > 0 == by > 0) {
            return Double.POSITIVE_INFINITY;
        }
        double x = ax + (bx - ax) * ay / (ay - by);
        return x < 0 ? Double.POSITIVE_INFINITY : x;
    }

    /**
     * Darkness 200 px wide from x 600 to 800, y 300 to 700, that the view reaches 70 px into. The origin at (500,
     * 500) sees 400 px.
     */
    @Nested
    class Darkness {

        private final Visibility.Darkness cloud = new Visibility.Darkness(
                new double[]{600, 300, 800, 300, 800, 700, 600, 700}, 70);

        private FogGrid view(double ox, double oy, List<Segment> walls, Visibility.Darkness... darkness) {
            FogGrid grid = FogGrid.empty(0, 0, 1200, 1000);
            grid.addPolygon(Visibility.sight(ox, oy, 400, walls, List.of(darkness)).polygon(), ox, oy, 400);
            return grid;
        }

        @Test
        void theViewReachesItsDepthIntoDarknessButNotBeyond() {
            FogGrid grid = view(500, 500, List.of(), cloud);

            assertThat(grid.at(580, 500)).isTrue();   // in front of it
            assertThat(grid.at(650, 500)).isTrue();   // 50 px in
            assertThat(grid.at(690, 500)).isFalse();  // 90 px in
            assertThat(grid.at(850, 500)).isFalse();  // behind it
            assertThat(grid.at(500, 250)).isTrue();   // beside it the view is open
        }

        @Test
        void theDepthIsMeasuredAlongTheLineOfSight() {
            FogGrid grid = view(500, 500, List.of(), cloud);

            // Seen at an angle, a point 60 px from the edge lies about 85 px along the line of sight.
            assertThat(grid.at(640, 380)).isTrue();   // about 50 px along the ray from where it enters
            assertThat(grid.at(660, 340)).isFalse();
        }

        @Test
        void fromInsideTheViewReachesItsDepthAndOutWhereTheEdgeIsCloser() {
            FogGrid deep = view(700, 500, List.of(), cloud);
            assertThat(deep.at(750, 500)).isTrue();
            assertThat(deep.at(700, 590)).isFalse();
            assertThat(deep.at(500, 500)).isFalse();  // the edge is 100 px away, more than the depth

            FogGrid nearEdge = view(620, 500, List.of(), cloud);
            assertThat(nearEdge.at(500, 500)).isTrue();  // only 20 px of darkness to cross
            assertThat(nearEdge.at(720, 500)).isFalse();
        }

        @Test
        void darknessThinnerThanItsDepthCanBeSeenThrough() {
            Visibility.Darkness thin = new Visibility.Darkness(new double[]{600, 300, 650, 300, 650, 700, 600, 700}, 70);

            assertThat(view(500, 500, List.of(), thin).at(750, 500)).isTrue();
        }

        @Test
        void atDepthZeroNothingInsideIsSeenAndFromInsideNothingAtAll() {
            Visibility.Darkness pitch = new Visibility.Darkness(cloud.outline(), 0);

            assertThat(view(500, 500, List.of(), pitch).at(610, 500)).isFalse();
            // Only the cell the origin stands on, which a token always sees.
            FogGrid inside = view(700, 500, List.of(), pitch);
            assertThat(inside.at(720, 500)).isFalse();
            assertThat(inside.at(500, 500)).isFalse();
        }

        @Test
        void aWallInsideDarknessIsSeenOnlyWithinTheDepth() {
            List<Segment> walls = List.of(new Segment(750, 400, 750, 600), new Segment(620, 650, 620, 680));
            Visibility.Sight sight = Visibility.sight(500, 500, 400, walls, List.of(cloud));

            assertThat(seen(sight)).doesNotContain(0).contains(1);
        }

        /** A round darkness, of as many corners as a round object has. */
        private static Visibility.Darkness round(double x, double y, double radius, double depth) {
            double[] outline = new double[48];
            for (int corner = 0; corner < 24; corner++) {
                double angle = 2 * Math.PI * corner / 24;
                outline[2 * corner] = x + radius * Math.cos(angle);
                outline[2 * corner + 1] = y + radius * Math.sin(angle);
            }
            return new Visibility.Darkness(outline, depth);
        }

        /** As many as a map may hold, all of which the origin is in, or that lie around it. */
        private static List<Visibility.Darkness> many(boolean around, double depth) {
            Random random = new Random(1);
            return IntStream.range(0, 500).mapToObj(i -> around
                    ? round(500 + 250 * Math.cos(i), 500 + 250 * Math.sin(i), 20 + random.nextDouble() * 20, depth)
                    : round(500 + random.nextDouble() * 50, 500, 700 + random.nextDouble() * 5, depth)).toList();
        }

        /** On few darknesses and on many: the rays end where the first of the walls and the darknesses ends them. */
        @ParameterizedTest
        @CsvSource({"1, 1", "2, 2", "3, 3", "4, 4", "5, 6", "6, 8", "7, 60", "8, 200", "9, 200"})
        void everyLineOfSightEndsWhereTheFirstOfAllEndsIt(long seed, int count) {
            Random random = new Random(seed);
            List<Segment> all = new ArrayList<>();
            for (int i = 0; i < 20; i++) {
                all.add(new Segment(random.nextDouble() * 1000, random.nextDouble() * 1000,
                        random.nextDouble() * 1000, random.nextDouble() * 1000));
            }
            List<Visibility.Darkness> darkness = new ArrayList<>();
            for (int i = 0; i < count; i++) {
                Visibility.Darkness area = round(random.nextDouble() * 1000, random.nextDouble() * 1000,
                        10 + random.nextDouble() * 300, random.nextInt(5) * 35);
                // From inside one of no depth nothing is seen, whatever the others do.
                boolean blind = area.depth() == 0 && Polygon.contains(area.outline(), 500, 500);
                darkness.add(blind ? new Visibility.Darkness(area.outline(), 35) : area);
            }
            double[] polygon = Visibility.sight(500, 500, 300, all, darkness, true).polygon();

            all.addAll(Polygon.edges(new double[]{50, 50, 950, 50, 950, 950, 50, 950}));
            int checked = 0;
            for (int i = 0; i < polygon.length; i += 2) {
                double dx = polygon[i] - 500;
                double dy = polygon[i + 1] - 500;
                double distance = Math.hypot(dx, dy);
                if (distance > 0 && all.stream().noneMatch(wall -> towardsAnEnd(wall, 500, 500, dx, dy))
                        && darkness.stream().flatMap(area -> Polygon.edges(area.outline()).stream())
                        .noneMatch(side -> towardsAnEnd(side, 500, 500, dx, dy))) {
                    double nearest = Math.min(
                            all.stream().mapToDouble(wall -> distanceAlong(wall, 500, 500, dx / distance, dy / distance))
                                    .min().orElseThrow(),
                            darkness.stream().mapToDouble(area -> stop(area, dx / distance, dy / distance))
                                    .min().orElseThrow());
                    assertThat(distance).isCloseTo(nearest, within(0.01));
                    checked++;
                }
            }
            assertThat(checked).isGreaterThan(20);
        }

        /** How far off the darkness ends the view from (500, 500) in the direction, or infinity when it does not. */
        private static double stop(Visibility.Darkness area, double dx, double dy) {
            double[] sides = Polygon.edges(area.outline()).stream()
                    .mapToDouble(side -> distanceAlong(side, 500, 500, dx, dy)).filter(Double::isFinite).sorted().toArray();
            if (sides.length == 0) {
                return Double.POSITIVE_INFINITY;
            }
            double enter = Polygon.contains(area.outline(), 500, 500) ? 0 : sides[0];
            return sides[sides.length - 1] - enter > area.depth() ? enter + area.depth() : Double.POSITIVE_INFINITY;
        }

        /** However many there are, they add no more rays than are cast at most, and five for each by its corners. */
        @ParameterizedTest
        @CsvSource({"true, 0", "true, 10", "false, 0", "false, 140", "false, 1390"})
        void aFieldOfVisionAmongVeryManyHoldsNoMoreThanAmongSome(boolean around, double depth) {
            double[] polygon = Visibility.sight(500, 500, 400, List.of(), many(around, depth)).polygon();

            // Three rays to each of the eight ends of the box's sides.
            assertThat(polygon.length / 2).isLessThanOrEqualTo(Visibility.MOST_DARKNESS_RAYS + 24
                    + (around ? 5 * 500 : 0));
        }

        /** Squares around the origin, few and so many that even rays are cast: the view stops just at their sides. */
        @ParameterizedTest
        @ValueSource(ints = {10, 100, 300})
        void nothingWithinPitchDarknessIsSeen(int count) {
            Random random = new Random(count);
            List<Visibility.Darkness> darkness = IntStream.range(0, count).mapToObj(i -> {
                double x = 3000 + (900 + random.nextDouble() * 900) * Math.cos(i);
                double y = 3000 + (900 + random.nextDouble() * 900) * Math.sin(i);
                return new Visibility.Darkness(new double[]{x, y, x + 200, y, x + 200, y + 200, x, y + 200}, 0);
            }).toList();

            double[] polygon = Visibility.sight(3000, 3000, 2100, List.of(), darkness).polygon();

            for (Visibility.Darkness area : darkness) {
                for (double along = 0.2; along < 200; along += 0.4) {
                    double x = area.outline()[0];
                    double y = area.outline()[1];
                    assertThat(Polygon.contains(polygon, x + along, y + 0.2)).isFalse();
                    assertThat(Polygon.contains(polygon, x + along, y + 199.8)).isFalse();
                    assertThat(Polygon.contains(polygon, x + 0.2, y + along)).isFalse();
                    assertThat(Polygon.contains(polygon, x + 199.8, y + along)).isFalse();
                }
            }
        }

        @Test
        void raysAreHalfADegreeApartAtMost_howeverManyDarknessesTheyCross() {
            for (List<Visibility.Darkness> darkness : List.of(List.of(round(500, 500, 300, 100)), many(false, 100))) {
                double[] polygon = Visibility.sight(500, 500, 400, List.of(), darkness, true).polygon();
                double last = Math.atan2(polygon[polygon.length - 1] - 500, polygon[polygon.length - 2] - 500);
                for (int i = 0; i < polygon.length; i += 2) {
                    double angle = Math.atan2(polygon[i + 1] - 500, polygon[i] - 500);
                    assertThat(Math.abs(Math.IEEEremainder(angle - last, 2 * Math.PI)))
                            .isLessThan(Math.toRadians(0.5) + 1e-6);
                    last = angle;
                }
            }
        }

        /** Each side of a darkness is tried only against the rays towards it, and not those that ended before it. */
        @Test
        void theViewAmongVeryManyIsWorkedOutQuickly() {
            assertTimeoutPreemptively(Duration.ofSeconds(20), () -> {
                for (int i = 0; i < 20; i++) {
                    Visibility.sight(500, 500, 400, List.of(), many(false, 1390));
                    Visibility.sight(500, 500, 400, List.of(), many(false, 140));
                }
            });
        }

        /**
         * Every end of a wall casts three rays, and all of them end in the darkness before it: in the one around it all,
         * or in one of the small ones nearer.
         */
        @ParameterizedTest
        @ValueSource(ints = {0, 1, 12})
        void manyWallsInDarknessAddLittleToWhatIsKept_andNothingToTheView(int small) {
            List<Segment> walls = IntStream.range(0, 2000).mapToObj(i -> new Segment(500 + 350 * Math.cos(i),
                    500 + 350 * Math.sin(i), 500 + 360 * Math.cos(i), 500 + 360 * Math.sin(i + 0.01))).toList();
            List<Visibility.Darkness> darkness = new ArrayList<>(List.of(round(500, 500, 400, 300)));
            for (int i = 0; i < small; i++) {
                darkness.add(round(500 + 120 * Math.cos(i * 0.5), 500 + 120 * Math.sin(i * 0.5), 15, 0));
            }

            double[] every = Visibility.sight(500, 500, 400, walls, darkness, true).polygon();
            double[] corners = Visibility.sight(500, 500, 400, walls, darkness).polygon();

            assertThat(every.length / 2).isGreaterThan(12_000);
            assertThat(corners.length / 2).isBetween(720, 2 * Visibility.MOST_DARKNESS_RAYS + 100);
            FogGrid all = FogGrid.empty(0, 0, 1000, 1000);
            all.addPolygon(every, 500, 500, 400);
            FogGrid kept = FogGrid.empty(0, 0, 1000, 1000);
            kept.addPolygon(corners, 500, 500, 400);
            assertThat(kept.toBytes()).isEqualTo(all.toBytes());
        }

        /** The darknesses are outside the room: rays that are close to each other for them meet its near walls. */
        @ParameterizedTest
        @ValueSource(ints = {0, 5, 30, 500})
        void theWallsOfASmallRoomAreSeenWhole(int count) {
            List<Segment> room = List.of(new Segment(395, 395, 605, 395), new Segment(605, 395, 605, 605),
                    new Segment(605, 605, 395, 605), new Segment(395, 605, 395, 395));
            List<Visibility.Darkness> darkness = IntStream.range(0, count)
                    .mapToObj(i -> round(1000 + i % 20 * 20, 300 + i / 20 * 20, 35, 0)).toList();

            Visibility.Sight sight = Visibility.sight(500, 500, 1400, room, darkness);

            for (int wall = 0; wall < room.size(); wall++) {
                int index = wall;
                assertThat(sight.glimpses().stream().filter(glimpse -> glimpse.wall() == index)
                        .mapToDouble(glimpse -> glimpse.to() - glimpse.from()).sum()).isBetween(0.97, 1.0001);
            }
        }

        /** The walls are all to the left, in a darkness, and squares of pitch darkness to the right. */
        @ParameterizedTest
        @ValueSource(longs = {1, 2, 3, 4, 5, 6, 7, 8})
        void manyWallsInDarknessOpenNoCornerOfAnother(long seed) {
            Random random = new Random(seed);
            List<Segment> walls = IntStream.range(0, 1300).mapToObj(_ -> {
                double angle = Math.PI + (random.nextDouble() - 0.5) * 2;
                double x = 3000 + 1900 * Math.cos(angle);
                double y = 3000 + 1900 * Math.sin(angle);
                return new Segment(x, y, x + 5, y + 5);
            }).toList();
            List<Visibility.Darkness> darkness = new ArrayList<>(List.of(round(3000, 3000, 2050, 1500)));
            for (int i = 0; i < 5; i++) {
                double x = 3500 + random.nextDouble() * 700;
                double y = 2000 + 400 * i + random.nextDouble() * 100;
                darkness.add(new Visibility.Darkness(new double[]{x, y, x + 200, y, x + 200, y + 200, x, y + 200}, 0));
            }

            double[] polygon = Visibility.sight(3000, 3000, 2100, walls, darkness).polygon();

            for (Visibility.Darkness area : darkness.subList(1, darkness.size())) {
                double x = area.outline()[0];
                double y = area.outline()[1];
                for (double along = 0.2; along < 200; along += 0.4) {
                    assertThat(Polygon.contains(polygon, x + along, y + 0.2)).isFalse();
                    assertThat(Polygon.contains(polygon, x + along, y + 199.8)).isFalse();
                    assertThat(Polygon.contains(polygon, x + 0.2, y + along)).isFalse();
                }
            }
        }
    }

    private static Set<Integer> seen(Visibility.Sight sight) {
        return sight.glimpses().stream().map(Visibility.Glimpse::wall).collect(Collectors.toSet());
    }

    /**
     * The rays' angles, three for every end of a wall, are put in order in one pass, and each wall is tried only where
     * its rays are: with what sorting them all, and trying every turn, gives.
     */
    @Nested
    class RayAngles {

        private static double[] allSorted(double[] sorted) {
            double[] all = new double[3 * sorted.length];
            for (int i = 0; i < sorted.length; i++) {
                all[3 * i] = sorted[i] - 1e-5;
                all[3 * i + 1] = sorted[i];
                all[3 * i + 2] = sorted[i] + 1e-5;
            }
            Arrays.sort(all);
            return all;
        }

        private static long[] bits(double[] values) {
            return Arrays.stream(values).mapToLong(Double::doubleToLongBits).toArray();
        }

        @ParameterizedTest
        @ValueSource(longs = {1, 2, 3, 4, 5, 6, 7, 8, 9, 10})
        void eachAngleWithItsNeighborsComesAsSortingThemAllGives_toTheBit(long seed) {
            Random random = new Random(seed);
            double[] angles = new double[random.nextInt(400)];
            for (int i = 0; i < angles.length; i++) {
                angles[i] = switch (random.nextInt(6)) {
                    // The same end of two walls, and ends less than a hair apart, whose neighbors lie between each other
                    case 0 -> i > 0 ? angles[i - 1] : 0;
                    case 1 -> i > 0 ? angles[i - 1] + (random.nextDouble() - 0.5) * 4e-5 : 0;
                    case 2 -> random.nextBoolean() ? Math.PI : -Math.PI;
                    case 3 -> random.nextBoolean() ? 0.0 : -0.0;
                    default -> (random.nextDouble() - 0.5) * 2 * Math.PI;
                };
            }
            Arrays.sort(angles);

            double[] merged = Visibility.withNeighbors(angles);

            assertThat(bits(merged)).isEqualTo(bits(allSorted(angles)));
        }

        @Test
        void noAnglesHaveNoNeighbors_andOneHasItsTwo() {
            assertThat(Visibility.withNeighbors(new double[0])).isEmpty();
            assertThat(Visibility.withNeighbors(new double[]{1})).containsExactly(1 - 1e-5, 1, 1 + 1e-5);
        }

        /**
         * A wall straight to the left spans the angles where they turn over, from just under pi to just over minus pi:
         * its rays are at both ends of the sorted angles, a turn apart.
         */
        @Test
        void aWallAcrossWhereTheAnglesTurnOverStopsTheViewOnBothSidesOfIt() {
            List<Segment> walls = List.of(new Segment(-100, -60, -100, 60), new Segment(300, 300, 320, 300));

            double[] polygon = Visibility.polygon(0, 0, 400, walls);

            assertThat(Polygon.contains(polygon, -50, 0)).isTrue();
            assertThat(Polygon.contains(polygon, -90, 50)).isTrue();
            assertThat(Polygon.contains(polygon, -90, -50)).isTrue();
            assertThat(Polygon.contains(polygon, -150, 0)).as("behind the wall").isFalse();
            assertThat(Polygon.contains(polygon, -150, 60)).isFalse();
            assertThat(Polygon.contains(polygon, -150, -60)).isFalse();
            assertThat(Polygon.contains(polygon, -150, 150)).as("past its end").isTrue();
            assertThat(Polygon.contains(polygon, -150, -150)).isTrue();
        }

        /** Walls in every direction, each a ring round the origin with gaps: nothing is seen through a wall. */
        @ParameterizedTest
        @ValueSource(longs = {1, 2, 3, 4, 5})
        void wallsAllRoundStopEveryRayThatMeetsThem(long seed) {
            Random random = new Random(seed);
            List<Segment> walls = new ArrayList<>();
            for (int i = 0; i < 40; i++) {
                double from = random.nextDouble() * 2 * Math.PI;
                double to = from + 0.05 + random.nextDouble() * 0.5;
                double far = 80 + random.nextInt(250);
                walls.add(new Segment(Math.cos(from) * far, Math.sin(from) * far, Math.cos(to) * far,
                        Math.sin(to) * far));
            }

            double[] polygon = Visibility.polygon(0, 0, 500, walls);

            for (int i = 0; i < 2000; i++) {
                double angle = random.nextDouble() * 2 * Math.PI;
                double far = 20 + random.nextDouble() * 400;
                double x = Math.cos(angle) * far;
                double y = Math.sin(angle) * far;
                Segment line = new Segment(0, 0, x, y);
                double nearest = walls.stream().mapToDouble(w -> crossing(line, w)).min().orElse(2);
                // Well clear of the wall that would hide or show it
                if (Math.abs(nearest - 1) * far > 2) {
                    assertThat(Polygon.contains(polygon, x, y)).as("%s, %s", x, y).isEqualTo(nearest > 1);
                }
            }
        }

        /** How far along {@code line} (0 to 1) it crosses the wall; 2 when it does not. */
        private static double crossing(Segment line, Segment wall) {
            double dx = line.x2() - line.x1();
            double dy = line.y2() - line.y1();
            double wx = wall.x2() - wall.x1();
            double wy = wall.y2() - wall.y1();
            double denominator = dx * wy - dy * wx;
            if (denominator == 0) {
                return 2;
            }
            double t = ((wall.x1() - line.x1()) * wy - (wall.y1() - line.y1()) * wx) / denominator;
            double u = ((wall.x1() - line.x1()) * dy - (wall.y1() - line.y1()) * dx) / denominator;
            return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : 2;
        }
    }

    /**
     * The polygon has a corner only where the view turns: not where a ray ended along a wall between two others, as
     * most do among many walls. Against the polygon with a point for every ray.
     */
    @Nested
    class Corners {

        private static List<Segment> walls(Random random, int count) {
            List<Segment> walls = new ArrayList<>();
            for (int i = 0; i < count; i++) {
                double x = random.nextDouble() * 1000;
                double y = random.nextDouble() * 1000;
                double angle = random.nextDouble() * Math.PI;
                double length = 20 + random.nextDouble() * 200;
                walls.add(new Segment(x, y, x + Math.cos(angle) * length, y + Math.sin(angle) * length));
            }
            return walls;
        }

        private static double area(double[] polygon) {
            double twice = 0;
            for (int i = 0; i < polygon.length; i += 2) {
                int next = (i + 2) % polygon.length;
                twice += polygon[i] * polygon[next + 1] - polygon[next] * polygon[i + 1];
            }
            return Math.abs(twice) / 2;
        }

        private static FogGrid cells(double[] polygon, double ox, double oy, double radius) {
            FogGrid grid = FogGrid.empty(0, 0, 1000, 1000);
            grid.addPolygon(polygon, ox, oy, radius);
            return grid;
        }

        /** How far the point is from the outline. */
        private static double offOutline(double[] polygon, double x, double y) {
            double nearest = Double.POSITIVE_INFINITY;
            for (int corner = 0; corner < polygon.length / 2; corner++) {
                nearest = Math.min(nearest, Polygon.edge(polygon, corner).distanceTo(x, y));
            }
            return nearest;
        }

        @ParameterizedTest
        @ValueSource(longs = {1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12})
        void theViewIsTheSameShape_withAFractionOfThePoints(long seed) {
            Random random = new Random(seed);
            List<Segment> walls = walls(random, 150);
            double ox = 300 + random.nextDouble() * 400;
            double oy = 300 + random.nextDouble() * 400;
            double radius = 250 + random.nextDouble() * 300;

            double[] every = Visibility.sight(ox, oy, radius, walls, List.of(), true).polygon();
            double[] corners = Visibility.sight(ox, oy, radius, walls).polygon();

            assertThat(corners.length).isLessThan(every.length / 3);
            assertThat(area(corners)).isCloseTo(area(every), within(1e-6));
            // Every corner is where a ray ended, in the rays' order.
            int at = 0;
            for (int i = 0; i < corners.length; i += 2) {
                while (at < every.length && (every[at] != corners[i] || every[at + 1] != corners[i + 1])) {
                    at += 2;
                }
                assertThat(at).as("corner %d is a ray's end, after the one before", i / 2).isLessThan(every.length);
                at += 2;
            }
            // And every ray ended on the outline.
            for (int i = 0; i < every.length; i += 2) {
                assertThat(offOutline(corners, every[i], every[i + 1])).isLessThan(1e-7);
            }
            assertThat(cells(corners, ox, oy, radius).toBytes()).isEqualTo(cells(every, ox, oy, radius).toBytes());
            assertThat(cells(corners, ox, oy, radius).cardinality()).isGreaterThan(10);
        }

        @ParameterizedTest
        @ValueSource(longs = {1, 2, 3, 4, 5, 6})
        void theViewIntoDarknessKeepsItsCurve(long seed) {
            Random random = new Random(seed);
            List<Segment> walls = walls(random, 60);
            double ox = 500;
            double oy = 500;
            List<Visibility.Darkness> darkness = List.of(
                    new Visibility.Darkness(new double[]{560, 380, 760, 380, 760, 620, 560, 620}, 30),
                    // The origin is inside this one.
                    new Visibility.Darkness(new double[]{440, 440, 540, 440, 540, 540, 440, 540}, 45));

            double[] every = Visibility.sight(ox, oy, 400, walls, darkness, true).polygon();
            double[] corners = Visibility.sight(ox, oy, 400, walls, darkness).polygon();

            assertThat(corners.length).isLessThanOrEqualTo(every.length);
            assertThat(area(corners)).isCloseTo(area(every), within(1e-6));
            for (int i = 0; i < every.length; i += 2) {
                assertThat(offOutline(corners, every[i], every[i + 1])).isLessThan(1e-7);
            }
            assertThat(cells(corners, ox, oy, 400).toBytes()).isEqualTo(cells(every, ox, oy, 400).toBytes());
        }

        @Test
        void anEmptyRoomIsTheBoxAroundTheView_andAWallAcrossItAddsItsEndsAndTheirShadows() {
            double[] open = Visibility.polygon(500, 500, 100, List.of());

            // The box around the view, half as large again as its radius: each of its corners, and the ray beside it
            // that ended on the next side (of the 24 rays cast, three by each end of each side).
            assertThat(open).hasSize(2 * 8);
            assertThat(Visibility.sight(500, 500, 100, List.of(), List.of(), true).polygon()).hasSize(2 * 24);
            assertThat(area(open)).isCloseTo(300.0 * 300, within(1e-3));

            double[] walled = Visibility.polygon(500, 500, 100, List.of(new Segment(450, 440, 550, 440)));

            // More corners by the wall's two ends, where the view goes on past each to the box.
            assertThat(walled.length).isBetween(2 * 12, 2 * 16);
            assertThat(Visibility.sight(500, 500, 100, List.of(new Segment(450, 440, 550, 440)), List.of(), true)
                    .polygon()).hasSize(2 * 30);
            assertThat(area(walled)).isLessThan(area(open));
            assertThat(Polygon.contains(walled, 500, 445)).isTrue();
            assertThat(Polygon.contains(walled, 500, 430)).isFalse();
        }

        @Test
        void theWallsSeenAreThoseOfEveryRay() {
            Random random = new Random(11);
            List<Segment> walls = walls(random, 150);

            assertThat(Visibility.sight(500, 500, 400, walls).glimpses())
                    .isEqualTo(Visibility.sight(500, 500, 400, walls, List.of(), true).glimpses())
                    .isNotEmpty();
        }
    }
}
