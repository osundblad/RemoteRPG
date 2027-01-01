package se.eris.rrpg.remoterpg.fog;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import se.eris.rrpg.remoterpg.domain.GridShape;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.KnownWallDto;
import se.eris.rrpg.remoterpg.dto.WallDto;

import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

/**
 * A wall that bends hides what the same lines drawn as walls of their own hide, and the players are told of it only the
 * stretches their PCs have looked at, never how it runs between two of them.
 */
class FogBentWallTests {

    private static WallDto wall(double... points) {
        List<Double> bends = new ArrayList<>();
        for (int i = 2; i < points.length - 2; i++) {
            bends.add(points[i]);
        }
        return new WallDto(UUID.randomUUID(), points[0], points[1], points[points.length - 2],
                points[points.length - 1], WallKind.WALL, false, false, null, null, null, bends, null);
    }

    private static List<WallDto> apart(WallDto wall) {
        return wall.segments().stream().map(s -> new WallDto(UUID.randomUUID(), s.x1(), s.y1(), s.x2(), s.y2(),
                WallKind.WALL, false, false, null)).toList();
    }

    private static FogContext context(SeenWalls seen) {
        FogGrid explored = FogGrid.empty(0, 0, 1400, 1400);
        return new FogContext(true, explored.emptied(), explored, null, seen, GridShape.SQUARES);
    }

    @ParameterizedTest
    @ValueSource(longs = {1, 2, 3, 4, 5, 6, 7, 8})
    void hidesAndShowsWhatItsLinesDoAsWallsOfTheirOwn(long seed) {
        Random random = new Random(seed);
        double[] points = new double[2 * 40];
        for (int i = 0; i < 40; i++) {
            double angle = 2 * Math.PI * i / 39;
            double radius = 300 + random.nextInt(200);
            points[2 * i] = Math.round(700 + Math.cos(angle) * radius);
            points[2 * i + 1] = Math.round(700 + Math.sin(angle) * radius);
        }
        points[78] = points[0];
        points[79] = points[1];
        WallDto bent = wall(points);
        List<WallDto> apart = apart(bent);
        for (int spot = 0; spot < 10; spot++) {
            List<FogCalculator.Eye> eye = List.of(new FogCalculator.Eye(random.nextInt(1400), random.nextInt(1400),
                    20, 0));
            FogGrid one = FogGrid.empty(0, 0, 1400, 1400);
            FogGrid many = one.emptied();
            SeenWalls seenOne = SeenWalls.none();
            SeenWalls seenMany = SeenWalls.none();

            FogCalculator.see(List.of(bent), List.of(), eye, null, one, seenOne);
            FogCalculator.see(apart, List.of(), eye, null, many, seenMany);

            assertThat(one.toBytes()).isEqualTo(many.toBytes());
            List<Segment> known = apart.stream().map(w -> context(seenMany).playerView(w, apart))
                    .filter(w -> w != null).flatMap(w -> w.segments().stream()).toList();
            WallDto view = context(seenOne).playerView(bent, List.of(bent));
            assertThat(view == null ? List.of() : view.segments()).isEqualTo(known);
        }
    }

    /**
     * The freehand tool takes an end that is somewhere along a wall half a pixel past it, kept to two decimals: too
     * far for a gap, and too short to be seen from behind the wall.
     */
    @ParameterizedTest
    @ValueSource(longs = {1, 2, 3, 4, 5, 6, 7, 8})
    void aWallDrawnUpToAnotherLeavesNoGap_andIsNotSeenFromBehindIt(long seed) {
        Random random = new Random(seed);
        for (int round = 0; round < 25; round++) {
            // A long wall through (700, 700) at any angle, one drawn up to it from its left, and one along the far side
            double angle = random.nextDouble() * Math.PI;
            double cos = Math.cos(angle);
            double sin = Math.sin(angle);
            WallDto straight = wall(700 - 2000 * cos, 700 - 2000 * sin, 700 + 2000 * cos, 700 + 2000 * sin);
            double slant = Math.toRadians(20 + random.nextInt(140));
            double dx = Math.cos(angle + slant);
            double dy = Math.sin(angle + slant);
            WallDto drawn = wall(hundredths(700 - 2000 * dx), hundredths(700 - 2000 * dy),
                    hundredths(700 - 300 * dx), hundredths(700 - 300 * dy),
                    hundredths(700 + 0.5 * dx), hundredths(700 + 0.5 * dy));
            List<WallDto> walls = List.of(straight, drawn);

            // Behind the long wall, near where the other meets it
            double along = random.nextInt(200) - 100;
            SeenWalls seenBehind = SeenWalls.none();
            see(walls, 700 + along * cos - 80 * sin, 700 + along * sin + 80 * cos, seenBehind);
            assertThat(context(seenBehind).playerView(drawn, walls)).isNull();

            // In the corner between them: nothing past the wall drawn
            double middle = angle + Math.PI + slant / 2;
            double eyeX = 700 + 150 * Math.cos(middle);
            double eyeY = 700 + 150 * Math.sin(middle);
            FogGrid visible = see(walls, eyeX, eyeY, SeenWalls.none());
            double side = side(drawn, eyeX, eyeY);
            for (int x = 7; x < 1400; x += 14) {
                for (int y = 7; y < 1400; y += 14) {
                    if (visible.at(x, y)) {
                        assertThat(side(straight, x, y) * side(straight, eyeX, eyeY)).isGreaterThan(-15);
                        assertThat(Math.signum(side) * distance(drawn, x, y)).isGreaterThan(-15);
                    }
                }
            }
        }
    }

    private static FogGrid see(List<WallDto> walls, double x, double y, SeenWalls seen) {
        FogGrid visible = FogGrid.empty(0, 0, 1400, 1400);
        FogCalculator.see(walls, List.of(), List.of(new FogCalculator.Eye(x, y, 20, 0)), null, visible, seen);
        return visible;
    }

    private static double hundredths(double value) {
        return Math.round(value * 100) / 100.0;
    }

    /** On which side of the line between the wall's ends the point is: 1 or -1. */
    private static double side(WallDto wall, double x, double y) {
        return Math.signum(distance(wall, x, y));
    }

    /** How far the point is from the line between the wall's ends, negative on its one side. */
    private static double distance(WallDto wall, double x, double y) {
        double dx = wall.x2() - wall.x1();
        double dy = wall.y2() - wall.y1();
        return (dx * (y - wall.y1()) - dy * (x - wall.x1())) / Math.hypot(dx, dy);
    }

    @Test
    void whatLiesBetweenTwoStretchesSeenIsNotTold() {
        // Down the left, a detour far to the right, and up again: seen at its first and last line only
        WallDto wall = wall(100, 0, 100, 70, 900, 70, 900, 140, 100, 140, 100, 210);
        SeenWalls seen = SeenWalls.none();
        seen.mark(wall.id(), 0, 70, 0, 1);
        int last = SeenWalls.count(70) + SeenWalls.count(800) + SeenWalls.count(70) + SeenWalls.count(800);
        seen.mark(wall.id(), last, 70, 0, 1);

        WallDto view = context(seen).playerView(wall, List.of(wall));

        assertThat(view.segments()).containsExactly(new Segment(100, 0, 100, 70), new Segment(100, 140, 100, 210));
        assertThat(view.bends()).containsExactly(100.0, 70.0, 100.0, 140.0);
        assertThat(view.gaps()).containsExactly(1);
        assertThat(view.toString().replace(view.id().toString(), "")).as("but for its random id")
                .doesNotContain("900");
    }

    @Test
    void aWallSeenUpToABendTellsNothingOfWhereItGoesFromThere() {
        WallDto wall = wall(0, 0, 50, 0, 50, 300); // the bend is in the middle of a piece's length from its start
        SeenWalls seen = SeenWalls.none();
        seen.mark(wall.id(), 0, 50, 0.9, 1);

        WallDto view = context(seen).playerView(wall, List.of(wall));

        assertThat(view.segments()).containsExactly(new Segment(35, 0, 50, 0));
        assertThat(view.bends()).isNull();
        assertThat(view.gaps()).isNull();
    }

    @Test
    void theGmIsToldTheStretchesKnown_thoseRoundABendAsOne() {
        WallDto wall = wall(0, 0, 70, 0, 70, 70, 140, 70, 140, 140);
        SeenWalls seen = SeenWalls.none();
        seen.mark(wall.id(), 0, 70, 0.5, 1);
        seen.mark(wall.id(), 2, 70, 0, 1);
        seen.mark(wall.id(), 6, 70, 0, 0.5);

        List<KnownWallDto> known = context(seen).toGmDto(List.of(wall)).knownWalls();

        assertThat(known).hasSize(2).allSatisfy(k -> assertThat(k.id()).isEqualTo(wall.id()));
        assertThat(known.getFirst().from()).isCloseTo(0.125, within(1e-9));
        assertThat(known.getFirst().to()).isCloseTo(0.5, within(1e-9));
        assertThat(known.getLast().from()).isCloseTo(0.75, within(1e-9));
        assertThat(known.getLast().to()).isCloseTo(0.875, within(1e-9));
    }

    @Test
    void aSecretDoorInACurveLooksAsThatCurve_whateverElseEndsThere() {
        UUID curve = UUID.randomUUID();
        WallDto cave = new WallDto(UUID.randomUUID(), 0, 0, 100, 100, WallKind.WALL, false, false, "#123456", null,
                null, List.of(100.0, 0.0), null, curve);
        WallDto caveElsewhere = new WallDto(UUID.randomUUID(), 800, 0, 900, 0, WallKind.WALL, false, false, "#123456",
                null, null, null, null, curve);
        WallDto passage = new WallDto(UUID.randomUUID(), 100, 100, 300, 120, WallKind.WALL, false, false, "#aa0000",
                null, null, List.of(150.0, 40.0), null, UUID.randomUUID());
        WallDto inLine = new WallDto(UUID.randomUUID(), 60, 150, 20, 200, WallKind.WALL, false, false, "#aa0000");
        WallDto restyledElsewhere = new WallDto(UUID.randomUUID(), 800, 0, 900, 0, WallKind.WALL, false, false,
                "#00ff00", null, null, null, null, curve);
        WallDto door = new WallDto(UUID.randomUUID(), 60, 150, 20, 190, WallKind.DOOR, false, false, "#aa0000", null,
                null, null, null, curve);

        for (List<WallDto> walls : List.of(List.of(passage, inLine, cave), List.of(cave, inLine, passage),
                List.of(restyledElsewhere, passage, cave), List.of(door, passage, caveElsewhere))) {
            assertThat(secret("#aa0000", curve).asPlainWallAmong(walls).color()).isEqualTo("#123456");
        }
        // Nothing is left of its curve: as any other secret door, the wall in line with it, or none
        assertThat(secret("#00ff00", curve).asPlainWallAmong(List.of(passage, inLine)).color()).isEqualTo("#aa0000");
        assertThat(secret("#00ff00", curve).asPlainWallAmong(List.of(passage)).color()).isEqualTo("#00ff00");
    }

    @Test
    void aSecretDoorInAStraightWallLooksLikeIt_whateverFreehandPassageStartsThere() {
        WallDto before = new WallDto(UUID.randomUUID(), 180, 0, 100, 100, WallKind.WALL, false, false, "#123456");
        WallDto passage = new WallDto(UUID.randomUUID(), 100, 100, 300, 300, WallKind.WALL, false, false, "#aa0000",
                null, null, List.of(100.9, 100.0), null, UUID.randomUUID());

        assertThat(secret("#aa0000", null).asPlainWallAmong(List.of(passage, before)).color()).isEqualTo("#123456");
    }

    private static WallDto secret(String color, UUID curve) {
        return new WallDto(UUID.randomUUID(), 100, 100, 60, 150, WallKind.SECRET_DOOR, false, false, color, null, null,
                null, null, curve);
    }

    @Test
    void aSecretDoorInLineWithOneOfItsLinesLooksLikeIt() {
        WallDto wall = new WallDto(UUID.randomUUID(), 0, 0, 200, 200, WallKind.WALL, false, false, "#123456", null,
                null, List.of(200.0, 0.0), null);
        WallDto secret = new WallDto(UUID.randomUUID(), 200, 200, 200, 270, WallKind.SECRET_DOOR, false, false, null);

        assertThat(secret.asPlainWallAmong(List.of(wall, secret)).color()).isEqualTo("#123456");
    }
}
