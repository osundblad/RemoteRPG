package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import static org.assertj.core.api.Assertions.assertThat;

class TokenSnapTests {

    /** Squares are 70 pixels, starting at 0: half squares every 35, square centres at 35 + 70n. */
    @ParameterizedTest
    @CsvSource({
            "FREE, 12.3, 12.3",
            "FREE, -40, -40",
            "HALF, 0, 0",
            "HALF, 17, 0",
            "HALF, 18, 35",
            "HALF, 100, 105",
            "HALF, -20, -35",
            "GRID, 0, 35",
            "GRID, 69.9, 35",
            "GRID, 70, 105",
            "GRID, 139, 105",
            "GRID, -1, -35",
    })
    void aCoordinateLandsOnTheNearestPlaceTheSnapAllows(TokenSnap snap, double value, double expected) {
        assertThat(snap.snap(value)).isEqualTo(expected);
    }
}
