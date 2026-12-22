package se.eris.rrpg.remoterpg.fog;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** The box around points and segments, and whether boxes and segments meet it. */
class BoxTests {

    private static final Box BOX = new Box(0, 0, 100, 50);

    @Test
    void theBoxAroundPointsRunsFromTheLeastToTheMost() {
        assertThat(Box.of(new double[]{30, 40, -10, 5, 20, 90})).isEqualTo(new Box(-10, 5, 30, 90));
        assertThat(Box.of(new double[]{7, 8})).isEqualTo(new Box(7, 8, 7, 8));
    }

    @Test
    void aStretchOfTheListGivesTheBoxAroundThosePointsOnly() {
        double[] points = {0, 0, 10, 20, 30, 5, 500, 500};

        assertThat(Box.of(points, 2, 6)).isEqualTo(new Box(10, 5, 30, 20));
    }

    @Test
    void theBoxAroundNothingOverlapsNothing() {
        Box none = Box.of(new double[0]);

        assertThat(none).isEqualTo(new Box(Double.POSITIVE_INFINITY, Double.POSITIVE_INFINITY,
                Double.NEGATIVE_INFINITY, Double.NEGATIVE_INFINITY));
        assertThat(none.overlaps(BOX)).isFalse();
        assertThat(Box.of(List.of())).isEqualTo(none);
    }

    @Test
    void theBoxAroundSegmentsHoldsBothEndsOfEach() {
        assertThat(Box.of(new Segment(40, 10, 20, 30))).isEqualTo(new Box(20, 10, 40, 30));
        assertThat(Box.of(List.of(new Segment(40, 10, 20, 30), new Segment(-5, 60, 0, 25))))
                .isEqualTo(new Box(-5, 10, 40, 60));
    }

    @Test
    void aWidenedBoxGrowsOnEverySide() {
        assertThat(BOX.widened(5)).isEqualTo(new Box(-5, -5, 105, 55));
    }

    @ParameterizedTest(name = "{0}, {1} to {2}, {3}: {4}")
    @CsvSource({
            "20,10,30,20,true",      // inside
            "-50,-50,200,200,true",  // around it
            "100,50,120,60,true",    // touching at a corner
            "101,0,120,50,false",    // right of it
            "0,-20,100,-1,false",    // above it
    })
    void boxesOverlapWhenTheyShareAnyPoint(double minX, double minY, double maxX, double maxY, boolean overlaps) {
        Box other = new Box(minX, minY, maxX, maxY);

        assertThat(BOX.overlaps(other)).isEqualTo(overlaps);
        assertThat(other.overlaps(BOX)).isEqualTo(overlaps);
    }

    @ParameterizedTest(name = "{0}, {1} to {2}, {3}: {4}")
    @CsvSource({
            "20,10,30,20,true",      // inside
            "110,0,120,50,true",     // ten to the right: just within reach
            "111,0,120,50,false",    // farther
            "0,-30,100,-10,true",    // ten above
            "0,61,100,70,false",     // eleven below
            "110,60,120,70,true",    // ten off along both axes: near, though farther off across the corner
    })
    void aBoxIsNearWhenItComesWithinReachAlongBothAxes(double minX, double minY, double maxX, double maxY,
                                                       boolean near) {
        assertThat(BOX.near(new Box(minX, minY, maxX, maxY), 10)).isEqualTo(near);
    }

    @ParameterizedTest(name = "{0}, {1} to {2}, {3}: {4}")
    @CsvSource({
            "-20,10,-1,40,true",     // left of it
            "110,10,120,40,true",    // right of it
            "10,-5,90,-1,true",      // above it
            "10,51,90,60,true",      // below it
            "-20,10,0,40,false",     // touching its left side
            "-20,-20,120,70,false",  // across it
            "-20,25,50,-30,false",   // crossing its top side
            "-30,20,20,-30,false",   // past its corner without meeting it: no side has both ends beyond it
    })
    void aSegmentMissesTheBoxWhenBothItsEndsLieBeyondOneSide(double x1, double y1, double x2, double y2,
                                                             boolean misses) {
        assertThat(BOX.misses(new Segment(x1, y1, x2, y2))).isEqualTo(misses);
        assertThat(BOX.misses(x2, y2, x1, y1)).isEqualTo(misses);
    }
}
