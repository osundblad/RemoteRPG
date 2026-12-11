package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import static org.assertj.core.api.Assertions.assertThat;

class TokenSnapTests {

    /**
     * Squares are 70 pixels, starting at 0: half squares every 35, square centres at 35 + 70n, grid corners at 70n. On
     * the grid a token an even number of squares across has its centre on a corner, so that it covers whole squares.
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
}
