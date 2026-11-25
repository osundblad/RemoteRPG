package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.fog.Segment;

import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class VttWallsTests {

    private static List<VttFile.Point> line(double... coordinates) {
        List<VttFile.Point> points = new ArrayList<>();
        for (int i = 0; i < coordinates.length; i += 2) {
            points.add(new VttFile.Point(coordinates[i], coordinates[i + 1]));
        }
        return points;
    }

    private static VttWalls.Segments walls(List<List<VttFile.Point>> walls, long room) {
        return VttWalls.segments(null, walls, List.of(), room);
    }

    @Test
    void aLineOfManyPointsBecomesAWallBetweenEachOfItsCorners() {
        assertThat(walls(List.of(line(1, 1, 2, 1, 3, 1, 3, 2)), 100).walls()).containsExactly(
                new Segment(70, 70, 210, 70), new Segment(210, 70, 210, 140));
    }

    @Test
    void placesAreCountedFromWhereTheMapStarts() {
        assertThat(VttWalls.segments(new VttFile.Point(1.0, 2.0), List.of(line(1, 2, 3, 2)), null, 100).walls())
                .containsExactly(new Segment(0, 0, 140, 0));
    }

    @Test
    void aClosedOutlineStaysClosed() {
        assertThat(walls(List.of(line(0, 0, 1, 0, 1, 1, 0, 1, 0, 0)), 100).walls()).containsExactly(
                new Segment(0, 0, 70, 0), new Segment(70, 0, 70, 70),
                new Segment(70, 70, 0, 70), new Segment(0, 70, 0, 0));
    }

    @Test
    void aStretchListedTwice_alsoTheOtherWayRoundOrAsAnObstacle_isOneWall() {
        VttWalls.Segments segments = VttWalls.segments(null, List.of(line(0, 0, 1, 0), line(1, 0, 0, 0)),
                List.of(line(0, 0, 1, 0), line(0, 0, 0, 1)), 100);

        assertThat(segments.walls()).containsExactly(new Segment(0, 0, 70, 0));
        assertThat(segments.obstacles()).containsExactly(new Segment(0, 0, 0, 70));
    }

    @Test
    void pointsHardlyApartAreOne_soAWallIsNeverTooShort_andTheEndsStay() {
        assertThat(walls(List.of(line(0, 0, 0.005, 0, 1, 0, 1, 1, 1, 1.005)), 100).walls()).containsExactly(
                new Segment(0, 0, 70, 0), new Segment(70, 0, 70, 70.35));
        assertThat(walls(List.of(line(1, 1), line(), line(1, 1, 1.005, 1), line(2, 2, 2, 2, 2, 2)), 100).walls())
                .isEmpty();
    }

    @Test
    void aBendThatCannotBeSeenIsStraightened_oneThatCanIsNot() {
        assertThat(walls(List.of(line(0, 0, 1, 0.005, 2, 0)), 100).walls()).hasSize(1);
        assertThat(walls(List.of(line(0, 0, 1, 0.02, 2, 0)), 100).walls()).hasSize(2);
    }

    @Test
    void aCavesOutlineIsSimplifiedAsFarAsTheRoomNeeds_stayingWithinATenthOfASquare() {
        List<VttFile.Point> outline = new ArrayList<>();
        for (int i = 0; i <= 20_000; i++) {
            double angle = 2 * Math.PI * i / 20_000;
            double radius = 20 + 0.5 * Math.sin(40 * angle);
            outline.add(new VttFile.Point(30 + radius * Math.cos(angle), 30 + radius * Math.sin(angle)));
        }

        VttWalls.Segments ample = walls(List.of(outline), 2_000);
        VttWalls.Segments tight = walls(List.of(outline), 300);

        assertThat(ample.count()).isBetween(300, 2_000);
        assertThat(tight.count()).isLessThanOrEqualTo(300);
        assertThat(outline).allSatisfy(point -> assertThat(tight.walls().stream()
                .mapToDouble(wall -> distance(point, wall)).min().orElseThrow()).isLessThanOrEqualTo(7.1));
    }

    private static double distance(VttFile.Point point, Segment wall) {
        double dx = wall.x2() - wall.x1();
        double dy = wall.y2() - wall.y1();
        double px = point.x() * 70 - wall.x1();
        double py = point.y() * 70 - wall.y1();
        double t = Math.clamp((px * dx + py * dy) / (dx * dx + dy * dy), 0.0, 1.0);
        return Math.hypot(px - t * dx, py - t * dy);
    }

    @Test
    void whatCannotBeMadeToFitIsMoreThanTheRoom() {
        assertThat(walls(List.of(line(0, 0, 1, 0, 1, 1, 0, 1, 0, 0)), 3).count()).isEqualTo(4);
    }
}
