package se.eris.rrpg.remoterpg.fog;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

class VisibilityTests {

    @Test
    void openFieldIsVisibleInTheWholeRadius() {
        FogGrid grid = FogGrid.empty(1000, 1000);
        double[] polygon = Visibility.polygon(500, 500, 200, List.of());
        grid.addPolygon(polygon, 500, 500, 200);

        assertThat(grid.at(500, 500)).isTrue();
        assertThat(grid.at(650, 500)).isTrue();
        assertThat(grid.at(500, 360)).isTrue();
        assertThat(grid.at(500, 250)).isFalse(); // beyond the radius
        assertThat(grid.at(660, 660)).isFalse(); // inside the box but outside the circle
    }

    @Test
    void aWallCastsAShadow() {
        List<Segment> wall = List.of(new Segment(600, 400, 600, 600));
        FogGrid grid = FogGrid.empty(1000, 1000);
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
        FogGrid grid = FogGrid.empty(1000, 1000);
        grid.addPolygon(Visibility.polygon(500, 500, 300, wall), 500, 500, 300);

        assertThat(grid.at(700, 520)).isTrue();
        assertThat(grid.at(700, 450)).isFalse();
    }

    @Test
    void aRoomKeepsTheOutsideDark() {
        List<Segment> room = List.of(
                new Segment(400, 400, 600, 400), new Segment(600, 400, 600, 600),
                new Segment(600, 600, 400, 600), new Segment(400, 600, 400, 400));
        FogGrid grid = FogGrid.empty(1000, 1000);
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
        FogGrid grid = FogGrid.empty(1000, 1000);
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

    private static Set<Integer> seen(Visibility.Sight sight) {
        return sight.glimpses().stream().map(Visibility.Glimpse::wall).collect(Collectors.toSet());
    }
}
