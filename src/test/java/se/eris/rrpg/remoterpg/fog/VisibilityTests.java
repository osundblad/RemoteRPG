package se.eris.rrpg.remoterpg.fog;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import java.util.Set;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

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
        double[] polygon = Visibility.sight(ox, oy, 300, walls).polygon();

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
    }

    private static Set<Integer> seen(Visibility.Sight sight) {
        return sight.glimpses().stream().map(Visibility.Glimpse::wall).collect(Collectors.toSet());
    }
}
