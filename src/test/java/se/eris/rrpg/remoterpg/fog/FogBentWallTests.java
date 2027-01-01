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
        assertThat(view.toString()).doesNotContain("900");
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
    void aSecretDoorInLineWithOneOfItsLinesLooksLikeIt() {
        WallDto wall = new WallDto(UUID.randomUUID(), 0, 0, 200, 200, WallKind.WALL, false, false, "#123456", null,
                null, List.of(200.0, 0.0), null);
        WallDto secret = new WallDto(UUID.randomUUID(), 200, 200, 200, 270, WallKind.SECRET_DOOR, false, false, null);

        assertThat(secret.asPlainWallAmong(List.of(wall, secret)).color()).isEqualTo("#123456");
    }
}
