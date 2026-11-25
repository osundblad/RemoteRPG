package se.eris.rrpg.remoterpg.fog;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

class SegmentTests {

    @ParameterizedTest
    @CsvSource({"50,30,30", "50,0,0", "-30,40,50", "130,-40,50", "100,0,0"})
    void theDistanceToASpotIsThatOfTheNearestPoint(double x, double y, double distance) {
        assertThat(new Segment(0, 0, 100, 0).distanceTo(x, y)).isCloseTo(distance, within(1e-9));
    }

    @ParameterizedTest
    @CsvSource({"10,10,0", "13,14,5"})
    void aSegmentOfNoLengthIsASpot(double x, double y, double distance) {
        assertThat(new Segment(10, 10, 10, 10).distanceTo(x, y)).isCloseTo(distance, within(1e-9));
    }
}
