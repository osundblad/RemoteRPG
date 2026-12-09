package se.eris.rrpg.remoterpg.fog;

import org.junit.jupiter.api.Test;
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
    @CsvSource({"50,30,900", "50,0,0", "-30,40,2500", "130,-40,2500", "100,0,0"})
    void theDistanceSquaredIsThatOfTheNearestPoint_squared(double x, double y, double squared) {
        assertThat(new Segment(0, 0, 100, 0).distanceSquaredTo(x, y)).isCloseTo(squared, within(1e-9));
        assertThat(new Segment(0, 0, 100, 0).distanceTo(x, y)).isCloseTo(Math.sqrt(squared), within(1e-9));
    }

    @ParameterizedTest
    @CsvSource({"10,10,0", "13,14,5"})
    void aSegmentOfNoLengthIsASpot(double x, double y, double distance) {
        assertThat(new Segment(10, 10, 10, 10).distanceTo(x, y)).isCloseTo(distance, within(1e-9));
        assertThat(new Segment(10, 10, 10, 10).along(x, y)).isZero();
        assertThat(new Segment(10, 10, 10, 10).normal(5)).containsExactly(0, 0);
    }

    @ParameterizedTest
    @CsvSource({"0,0,100,0,0,7", "0,0,0,100,-7,0", "100,0,0,0,0,-7", "0,0,30,40,-5.6,4.2"})
    void theNormalIsAsLongAsAsked_toTheRightOfTheWayItRuns_onABoardWhoseYRunsDown(
            double x1, double y1, double x2, double y2, double nx, double ny) {
        Segment segment = new Segment(x1, y1, x2, y2);

        assertThat(segment.normal(7)).containsExactly(new double[]{nx, ny}, within(1e-9));
        assertThat(segment.normal(-7)).containsExactly(new double[]{-nx, -ny}, within(1e-9));
    }

    @ParameterizedTest
    @CsvSource({"50,30,0.5", "0,-7,0", "25,0,0.25", "-30,40,0", "130,-40,1", "100,0,1"})
    void theNearestPointLiesSoFarAlongIt_fromItsFirstEndToItsSecond(double x, double y, double along) {
        assertThat(new Segment(0, 0, 100, 0).along(x, y)).isEqualTo(along);
        assertThat(new Segment(100, 0, 0, 0).along(x, y)).isEqualTo(1 - along);
    }

    @ParameterizedTest
    @CsvSource({
            "-50,50,150,50,0.25,0.75",   // across the box, both ends outside
            "20,20,80,80,0,1",           // wholly inside
            "50,50,150,50,0,0.5",        // leaves by the right side
            "150,50,50,50,0.5,1",        // comes in by the right side
            "0,-50,100,150,0.25,0.75",   // slanting through the top and the bottom
            "0,0,100,0,0,1",             // along the top side
    })
    void theStretchInsideABoxIsGivenAsFractionsAlongIt(double x1, double y1, double x2, double y2, double from,
                                                       double to) {
        assertThat(new Segment(x1, y1, x2, y2).insideBox(0, 0, 100, 100))
                .containsExactly(new double[]{from, to}, within(1e-9));
    }

    @ParameterizedTest
    @CsvSource({
            "-50,-10,150,-10",   // above it, along it
            "-10,50,-10,80",     // left of it, across nothing
            "150,0,250,100",     // right of it
            "-60,40,40,-60",     // past its corner
            "120,120,120,120",   // a spot outside it
    })
    void noneOfASegmentThatMissesTheBoxIsInside(double x1, double y1, double x2, double y2) {
        assertThat(new Segment(x1, y1, x2, y2).insideBox(0, 0, 100, 100)).isNull();
    }

    @Test
    void aSpotInsideTheBoxIsWhollyInside() {
        assertThat(new Segment(30, 40, 30, 40).insideBox(0, 0, 100, 100)).containsExactly(0, 1);
    }
}
