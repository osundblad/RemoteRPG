package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

class TokenSizeTests {

    @ParameterizedTest
    @ValueSource(doubles = {0.5, 1, 2, 3, 4})
    void theSizesAreHalfToFourSquares(double size) {
        assertThat(TokenSize.valid(size)).isTrue();
    }

    @ParameterizedTest
    @ValueSource(doubles = {0, -1, 0.25, 1.5, 5, Double.NaN, Double.POSITIVE_INFINITY})
    void otherSizesAreNot(double size) {
        assertThat(TokenSize.valid(size)).isFalse();
    }

    /** A ½ token still takes its square; a big one counts from its edge, so it reaches half a square more per size. */
    @ParameterizedTest
    @CsvSource({"0.5, 1, 0", "1, 1, 0", "2, 2, 0.5", "3, 3, 1", "4, 4, 1.5"})
    void aSizeHasAFootprintAndAnExtraReach(double size, int across, double extra) {
        assertThat(TokenSize.across(size)).isEqualTo(across);
        assertThat(TokenSize.extraReach(size)).isEqualTo(extra);
    }

    @Test
    void aTokenOfOneSquareIsLookedAtInItsCentre() {
        List<double[]> looked = new ArrayList<>();
        TokenSize.anySquareCentre(105, 35, 1, (x, y) -> {
            looked.add(new double[]{x, y});
            return false;
        });
        assertThat(looked).containsExactly(new double[]{105, 35});
    }

    /** A 2×2 token centered on the corner at (140, 70) covers the squares from (70, 0) to (210, 140). */
    @Test
    void aBigTokenIsLookedAtInTheCentreOfEachOfItsSquares() {
        List<double[]> looked = new ArrayList<>();
        TokenSize.anySquareCentre(140, 70, 2, (x, y) -> {
            looked.add(new double[]{x, y});
            return false;
        });
        assertThat(looked).containsExactlyInAnyOrder(new double[]{105, 35}, new double[]{175, 35},
                new double[]{105, 105}, new double[]{175, 105});
    }

    @Test
    void anySquareCentreStopsAtTheFirstThatHolds() {
        List<double[]> looked = new ArrayList<>();
        boolean found = TokenSize.anySquareCentre(140, 140, 4, (x, y) -> {
            looked.add(new double[]{x, y});
            return y > 100;
        });
        assertThat(found).isTrue();
        assertThat(looked).hasSizeLessThan(16);
        assertThat(TokenSize.anySquareCentre(140, 140, 4, (_, y) -> y > 300)).isFalse();
    }

    /** Growing keeps the footprint's top left square: a 1 in the square (0, 0) to (70, 70) grows right and down. */
    @ParameterizedTest
    @CsvSource({"35, 1, 2, 70", "35, 1, 3, 105", "35, 1, 4, 140", "70, 2, 1, 35", "140, 4, 2, 70", "35, 0.5, 1, 35",
            "35, 1, 0.5, 35"})
    void resizingKeepsTheTopLeftWhereItWas(double centre, double from, double to, double expected) {
        assertThat(TokenSize.resized(centre, from, to)).isEqualTo(expected);
        assertThat(TokenSize.resized(TokenSize.resized(centre, from, to), to, from)).isEqualTo(centre);
    }

    @Test
    void onHexesATokenIsLookedAtInTheMiddleOfEachOfItsHexes() {
        List<double[]> one = new ArrayList<>();
        TokenSize.anyCellCentre(GridShape.HEX_POINTY, 35, Hexes.RADIUS, 1, (x, y) -> one.add(new double[]{x, y}));
        assertThat(one).containsExactly(new double[]{35, Hexes.RADIUS});

        BoardPoint corner = Hexes.nearestCorner(GridShape.HEX_FLAT, 200, 200);
        List<BoardPoint> three = new ArrayList<>();
        TokenSize.anyCellCentre(GridShape.HEX_FLAT, corner.x(), corner.y(), 2,
                (x, y) -> !three.add(new BoardPoint(x, y)));
        assertThat(three).hasSize(3).allSatisfy(p -> assertThat(p.distanceTo(corner))
                .isCloseTo(Hexes.RADIUS, within(1e-9)));

        List<BoardPoint> twelve = new ArrayList<>();
        TokenSize.anyCellCentre(GridShape.HEX_POINTY, 0, 0, 4, (x, y) -> !twelve.add(new BoardPoint(x, y)));
        assertThat(twelve).hasSize(12);
    }

    @Test
    void onHexesATokenOffTheGridIsLookedAtWhereItsHexesWouldBe_movedWithIt() {
        BoardPoint middle = Hexes.centre(GridShape.HEX_POINTY, new Hexes.Hex(2, 1));
        List<BoardPoint> seen = new ArrayList<>();
        TokenSize.anyCellCentre(GridShape.HEX_POINTY, middle.x() + 10, middle.y() - 5, 3,
                (x, y) -> !seen.add(new BoardPoint(x - 10, y + 5)));

        assertThat(seen).hasSize(7).contains(middle);
        assertThat(TokenSize.anyCellCentre(GridShape.HEX_POINTY, 0, 0, 3, (x, y) -> x > 60)).isTrue();
        assertThat(TokenSize.anyCellCentre(GridShape.SQUARES, 35, 35, 1, (x, y) -> x == 35 && y == 35)).isTrue();
    }

    @ParameterizedTest
    @CsvSource({"1, 3", "3, 1", "0.5, 4", "4, 2"})
    void onHexesResizingKeepsTheCentre_onSquaresTheTopLeft(double from, double to) {
        assertThat(TokenSize.resized(GridShape.HEX_FLAT, 123, 45, from, to)).isEqualTo(new BoardPoint(123, 45));
        assertThat(TokenSize.resized(GridShape.SQUARES, 123, 45, from, to))
                .isEqualTo(new BoardPoint(TokenSize.resized(123, from, to), TokenSize.resized(45, from, to)));
    }
}
