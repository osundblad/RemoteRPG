package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import static org.assertj.core.api.Assertions.assertThat;

/** The distance between points on the board, and the points between them. */
class BoardPointTests {

    @ParameterizedTest(name = "{0} of the way: {1}, {2}")
    @CsvSource({"0, 10, 20", "1, 40, 60", "0.5, 25, 40", "0.25, 17.5, 30", "-0.5, -5, 0", "1.5, 55, 80"})
    void thePointSoFarTowardsAnotherLiesOnTheLineBetweenThem(double t, double x, double y) {
        assertThat(new BoardPoint(10, 20).towards(new BoardPoint(40, 60), t)).isEqualTo(new BoardPoint(x, y));
    }

    @ParameterizedTest(name = "to {0}, {1}: {2}")
    @CsvSource({"40, 60, 50", "10, 20, 0", "-20, -20, 50"})
    void theDistanceIsAStraightLine(double x, double y, double distance) {
        assertThat(new BoardPoint(10, 20).distanceTo(new BoardPoint(x, y))).isEqualTo(distance);
        assertThat(new BoardPoint(x, y).distanceTo(new BoardPoint(10, 20))).isEqualTo(distance);
    }
}
