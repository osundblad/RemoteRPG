package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.EnumSource;
import se.eris.rrpg.remoterpg.domain.Hexes.Hex;

import java.util.Comparator;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

/**
 * Hexes are 70 pixels across their flat sides (as wide as a square), so 40.41 from the middle to a corner, their rows
 * (pointy top) or columns (flat top) 60.62 apart, and the first one's top and left edges on the board's (0, 0).
 */
class HexesTests {

    private static final double OFF = 1e-9;
    /** How far a corner or side middle may be off, put on its lattice. */
    private static final double ON_LATTICE = 1e-6;

    @ParameterizedTest
    @EnumSource(value = GridShape.class, names = {"HEX_FLAT", "HEX_POINTY"})
    void theFirstHexTouchesTheBoardsTopAndLeftEdges(GridShape shape) {
        List<BoardPoint> corners = Hexes.corners(shape, new Hex(0, 0));

        assertThat(corners.stream().mapToDouble(BoardPoint::x).min().orElseThrow()).isZero();
        assertThat(corners.stream().mapToDouble(BoardPoint::y).min().orElseThrow()).isZero();
    }

    @Test
    void pointyTopHexesGoInRowsAndFlatTopOnesInColumns() {
        assertThat(Hexes.centre(GridShape.HEX_POINTY, new Hex(0, 0))).isEqualTo(new BoardPoint(35, Hexes.RADIUS));
        assertThat(Hexes.centre(GridShape.HEX_POINTY, new Hex(1, 0)))
                .isEqualTo(new BoardPoint(105, Hexes.RADIUS));
        assertThat(Hexes.centre(GridShape.HEX_POINTY, new Hex(0, 1)).y()).isCloseTo(101.036, within(0.001));
        assertThat(Hexes.centre(GridShape.HEX_FLAT, new Hex(0, 0))).isEqualTo(new BoardPoint(Hexes.RADIUS, 35));
        assertThat(Hexes.centre(GridShape.HEX_FLAT, new Hex(1, 0))).isEqualTo(new BoardPoint(Hexes.RADIUS, 105));
        assertThat(Hexes.ROW).isCloseTo(60.622, within(0.001));
    }

    @ParameterizedTest
    @EnumSource(value = GridShape.class, names = {"HEX_FLAT", "HEX_POINTY"})
    void aPointLiesInTheHexWhoseMiddleIsNearest(GridShape shape) {
        for (double x = -200; x <= 200; x += 7.3) {
            for (double y = -200; y <= 200; y += 6.1) {
                BoardPoint point = new BoardPoint(x, y);
                Hex in = Hexes.at(shape, x, y);
                Hex nearest = Hexes.within(in, 1).stream()
                        .min(Comparator.comparingDouble(h -> Hexes.centre(shape, h).distanceTo(point)))
                        .orElseThrow();
                assertThat(in).as("(%s, %s)", x, y).isEqualTo(nearest);
            }
        }
    }

    @ParameterizedTest
    @EnumSource(value = GridShape.class, names = {"HEX_FLAT", "HEX_POINTY"})
    void aHexsMiddleLiesInIt_andItsNeighboursAreAStepAndAHexWidthAway(GridShape shape) {
        for (Hex hex : Hexes.within(new Hex(2, -3), 3)) {
            BoardPoint middle = Hexes.centre(shape, hex);
            assertThat(Hexes.at(shape, middle.x(), middle.y())).isEqualTo(hex);
            for (Hex next : hex.neighbours()) {
                assertThat(next.steps(hex)).isOne();
                assertThat(Hexes.centre(shape, next).distanceTo(middle)).isCloseTo(70, within(OFF));
            }
        }
    }

    @Test
    void stepsCountTheHexesBetween() {
        assertThat(new Hex(0, 0).steps(new Hex(0, 0))).isZero();
        assertThat(new Hex(0, 0).steps(new Hex(3, -1))).isEqualTo(3);
        assertThat(new Hex(0, 0).steps(new Hex(-2, -2))).isEqualTo(4);
        assertThat(Hexes.within(new Hex(5, 5), 0)).containsExactly(new Hex(5, 5));
        assertThat(Hexes.within(new Hex(5, 5), 2)).hasSize(19)
                .allMatch(h -> h.steps(new Hex(5, 5)) <= 2);
    }

    @ParameterizedTest
    @EnumSource(value = GridShape.class, names = {"HEX_FLAT", "HEX_POINTY"})
    void cornersAreARadiusOut_andSideMiddlesHalfwayToTheNeighbours(GridShape shape) {
        Hex hex = new Hex(1, 2);
        BoardPoint middle = Hexes.centre(shape, hex);

        assertThat(Hexes.corners(shape, hex)).hasSize(6)
                .allSatisfy(c -> assertThat(c.distanceTo(middle)).isCloseTo(Hexes.RADIUS, within(ON_LATTICE)));
        List<BoardPoint> halfway = hex.neighbours().stream().map(n -> Hexes.centre(shape, n))
                .map(n -> new BoardPoint((n.x() + middle.x()) / 2, (n.y() + middle.y()) / 2)).toList();
        assertThat(Hexes.sideMiddles(shape, hex)).hasSize(6).allSatisfy(m -> assertThat(halfway)
                .anySatisfy(h -> assertThat(h.distanceTo(m)).isCloseTo(0, within(ON_LATTICE))));
    }

    @Test
    void flatTopHexesArePointyTopOnesMirroredAlongTheDiagonal() {
        for (Hex hex : Hexes.within(new Hex(0, 0), 2)) {
            BoardPoint pointy = Hexes.centre(GridShape.HEX_POINTY, hex);
            assertThat(Hexes.centre(GridShape.HEX_FLAT, hex)).isEqualTo(new BoardPoint(pointy.y(), pointy.x()));
        }
        assertThat(Hexes.at(GridShape.HEX_FLAT, 101, 70)).isEqualTo(Hexes.at(GridShape.HEX_POINTY, 70, 101));
    }

    @ParameterizedTest
    @EnumSource(value = GridShape.class, names = {"HEX_FLAT", "HEX_POINTY"})
    void theNearestCornerIsOneOfTheHexItLiesIn_andWithinARadius(GridShape shape) {
        for (double x = -100; x <= 100; x += 9.7) {
            for (double y = -100; y <= 100; y += 8.9) {
                BoardPoint corner = Hexes.nearestCorner(shape, x, y);
                assertThat(corner.distanceTo(new BoardPoint(x, y))).isLessThanOrEqualTo(Hexes.RADIUS + ON_LATTICE);
                assertThat(Hexes.corners(shape, Hexes.at(shape, x, y))).contains(corner);
            }
        }
    }

    @ParameterizedTest
    @EnumSource(value = GridShape.class, names = {"HEX_FLAT", "HEX_POINTY"})
    void aCornerIsTheSamePointFromEachOfItsThreeHexes_andASideMiddleFromBothOfItsTwo(GridShape shape) {
        for (Hex hex : Hexes.within(new Hex(7, -4), 2)) {
            for (BoardPoint corner : Hexes.corners(shape, hex)) {
                long sharing = Hexes.within(hex, 1).stream().filter(h -> Hexes.corners(shape, h).contains(corner))
                        .count();
                assertThat(sharing).isEqualTo(3);
                assertThat(Hexes.spot(shape, corner.x(), corner.y(), 2)).isEqualTo(corner);
            }
            for (BoardPoint side : Hexes.sideMiddles(shape, hex)) {
                assertThat(Hexes.within(hex, 1).stream().filter(h -> Hexes.sideMiddles(shape, h).contains(side)))
                        .hasSize(2);
            }
        }
    }

    @ParameterizedTest
    @CsvSource({
            "HEX_POINTY, 0.5, 1", "HEX_POINTY, 1, 1", "HEX_POINTY, 2, 3", "HEX_POINTY, 3, 7", "HEX_POINTY, 4, 12",
            "HEX_FLAT, 0.5, 1", "HEX_FLAT, 1, 1", "HEX_FLAT, 2, 3", "HEX_FLAT, 3, 7", "HEX_FLAT, 4, 12",
    })
    void aTokenTakesTheHexesWhoseMiddlesAreInsideItsCircle(GridShape shape, double size, int hexes) {
        for (double x = -60; x <= 60; x += 13.1) {
            for (double y = -60; y <= 60; y += 11.3) {
                List<Hex> footprint = Hexes.footprint(shape, x, y, size);
                assertThat(footprint).as("(%s, %s)", x, y).hasSize(hexes).doesNotHaveDuplicates();
                BoardPoint spot = Hexes.spot(shape, x, y, size);
                assertThat(footprint).allSatisfy(h -> assertThat(Hexes.centre(shape, h).distanceTo(spot))
                        .isLessThan(size * 35));
            }
        }
    }

    @ParameterizedTest
    @EnumSource(value = GridShape.class, names = {"HEX_FLAT", "HEX_POINTY"})
    void oddSizesLandInTheMiddleOfAHex_andEvenOnesWhereThreeMeet(GridShape shape) {
        Hex hex = Hexes.at(shape, 123, 77);
        assertThat(Hexes.spot(shape, 123, 77, 1)).isEqualTo(Hexes.centre(shape, hex));
        assertThat(Hexes.spot(shape, 123, 77, 0.5)).isEqualTo(Hexes.centre(shape, hex));
        assertThat(Hexes.spot(shape, 123, 77, 3)).isEqualTo(Hexes.centre(shape, hex));
        BoardPoint corner = Hexes.spot(shape, 123, 77, 2);
        assertThat(corner).isEqualTo(Hexes.nearestCorner(shape, 123, 77));
        List<Hex> three = Hexes.footprint(shape, 123, 77, 2);
        assertThat(three).allSatisfy(a -> assertThat(three).allMatch(b -> a.steps(b) <= 1));
    }
}
