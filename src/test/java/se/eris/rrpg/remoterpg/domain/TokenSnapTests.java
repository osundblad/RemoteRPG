package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.EnumSource;

import static org.assertj.core.api.Assertions.assertThat;

class TokenSnapTests {

    /**
     * Squares are 70 pixels, starting at 0: half squares every 35, square centers at 35 + 70n, grid corners at 70n. On
     * the grid a token an even number of squares across has its center on a corner, so that it covers whole squares.
     */
    @ParameterizedTest
    @CsvSource({
            "FREE, 1, 12.3, 12.3",
            "FREE, 4, -40, -40",
            "HALF, 1, 0, 0",
            "HALF, 1, 17, 0",
            "HALF, 1, 18, 35",
            "HALF, 1, 100, 105",
            "HALF, 1, -20, -35",
            "HALF, 2, 18, 35",
            "GRID, 1, 0, 35",
            "GRID, 1, 69.9, 35",
            "GRID, 1, 70, 105",
            "GRID, 1, 139, 105",
            "GRID, 1, -1, -35",
            "GRID, 0.5, 69.9, 35",
            "GRID, 3, 70, 105",
            "GRID, 2, 34, 0",
            "GRID, 2, 36, 70",
            "GRID, 2, 100, 70",
            "GRID, 4, 106, 140",
            "GRID, 4, -36, -70",
    })
    void aCoordinateLandsOnTheNearestPlaceTheSnapAllows(TokenSnap snap, double size, double value, double expected) {
        assertThat(snap.snap(value, size)).isEqualTo(expected);
    }

    @ParameterizedTest
    @EnumSource(value = GridShape.class, names = {"HEX_FLAT", "HEX_POINTY"})
    void onHexesATokenLandsInTheMiddleOfAHex_orWhereThreeMeet_andHalfActsAsGrid(GridShape shape) {
        BoardPoint middle = Hexes.centre(shape, Hexes.at(shape, 150, 160));
        BoardPoint corner = Hexes.nearestCorner(shape, 150, 160);

        assertThat(TokenSnap.FREE.snap(shape, 150, 160, 1)).isEqualTo(new BoardPoint(150, 160));
        assertThat(TokenSnap.GRID.snap(shape, 150, 160, 1)).isEqualTo(middle);
        assertThat(TokenSnap.GRID.snap(shape, 150, 160, 3)).isEqualTo(middle);
        assertThat(TokenSnap.GRID.snap(shape, 150, 160, 2)).isEqualTo(corner);
        assertThat(TokenSnap.HALF.snap(shape, 150, 160, 1)).isEqualTo(middle);
        assertThat(TokenSnap.HALF.snap(shape, 150, 160, 4)).isEqualTo(corner);
    }

    @ParameterizedTest
    @EnumSource(TokenSnap.class)
    void onSquaresAPointLandsAsEachOfItsCoordinatesDoes(TokenSnap snap) {
        assertThat(snap.snap(GridShape.SQUARES, 18, 100, 2)).isEqualTo(new BoardPoint(snap.snap(18, 2),
                snap.snap(100, 2)));
    }
}
