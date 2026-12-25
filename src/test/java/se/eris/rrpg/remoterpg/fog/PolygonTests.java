package se.eris.rrpg.remoterpg.fog;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import static org.assertj.core.api.Assertions.assertThat;

/** The center, the sides and the inside of a polygon given as a flat list of corners. */
class PolygonTests {

    private static final double[] TRIANGLE = {0, 0, 90, 0, 0, 30};

    @Test
    void theCenterIsTheMeanOfTheCorners() {
        assertThat(Polygon.center(TRIANGLE)).containsExactly(30, 10);
        assertThat(Polygon.center(new double[]{-10, -10, 10, -10, 10, 10, -10, 10})).containsExactly(0, 0);
    }

    @Test
    void theSidesRunFromCornerToCorner_andTheLastBackToTheFirst() {
        assertThat(Polygon.edges(TRIANGLE)).containsExactly(new Segment(0, 0, 90, 0), new Segment(90, 0, 0, 30),
                new Segment(0, 30, 0, 0));
        assertThat(Polygon.edge(TRIANGLE, 2)).isEqualTo(new Segment(0, 30, 0, 0));
    }

    /** An L: a square of 100 with its top right quarter cut away. */
    private static final double[] L = {0, 0, 50, 0, 50, 50, 100, 50, 100, 100, 0, 100};

    @ParameterizedTest(name = "{0}, {1}: {2}")
    @CsvSource({
            "25,25,true",     // the upper arm
            "75,75,true",     // the right arm
            "25,75,true",     // the corner
            "75,25,false",    // the quarter cut away
            "150,50,false",   // right of it
            "-1,50,false",    // left of it
            "50,-1,false",    // above it
    })
    void aPointIsInsideWhenALineFromItCrossesTheSidesAnOddNumberOfTimes(double x, double y, boolean inside) {
        assertThat(Polygon.contains(L, x, y)).isEqualTo(inside);
    }

    @Test
    void itIsAsWideAsItsTwoFarthestCornersAreApart() {
        assertThat(Polygon.width(new double[]{0, 0, 30, 0, 30, 40, 0, 40})).isEqualTo(50);
        assertThat(Polygon.width(new double[0])).isZero();
    }

    @Test
    void nothingIsInsideAPolygonOfNoCorners() {
        assertThat(Polygon.contains(new double[0], 0, 0)).isFalse();
    }

    @Test
    void aSideCrossesALineBetweenItsEnds_aCornerOnTheLineCountingWithTheSmallerY() {
        // The side from the last corner (0, 30) to the first (0, 0), and the one from there on to (90, 0)
        assertThat(Polygon.crosses(TRIANGLE, 0, 2, 15)).isTrue();
        assertThat(Polygon.crossingX(TRIANGLE, 0, 2, 15)).isZero();
        assertThat(Polygon.crosses(TRIANGLE, 2, 1, 15)).isTrue();
        assertThat(Polygon.crossingX(TRIANGLE, 2, 1, 15)).isEqualTo(45);
        assertThat(Polygon.crosses(TRIANGLE, 1, 0, 15)).isFalse();
        // At y = 0 both corners on the line count with the smaller y: the sides from them down to (0, 30) cross it,
        // the side between them does not
        assertThat(Polygon.crosses(TRIANGLE, 0, 2, 0)).isTrue();
        assertThat(Polygon.crosses(TRIANGLE, 2, 1, 0)).isTrue();
        assertThat(Polygon.crosses(TRIANGLE, 1, 0, 0)).isFalse();
        // At y = 30 the corner on the line counts with the smaller y, as all the others: no side crosses it
        assertThat(Polygon.crosses(TRIANGLE, 0, 2, 30)).isFalse();
        assertThat(Polygon.crosses(TRIANGLE, 2, 1, 30)).isFalse();
    }
}
