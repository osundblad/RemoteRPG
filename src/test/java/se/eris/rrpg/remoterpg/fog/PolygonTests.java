package se.eris.rrpg.remoterpg.fog;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/** The centre and the sides of a polygon given as a flat list of corners. */
class PolygonTests {

    private static final double[] TRIANGLE = {0, 0, 90, 0, 0, 30};

    @Test
    void theCentreIsTheMeanOfTheCorners() {
        assertThat(Polygon.centre(TRIANGLE)).containsExactly(30, 10);
        assertThat(Polygon.centre(new double[]{-10, -10, 10, -10, 10, 10, -10, 10})).containsExactly(0, 0);
    }

    @Test
    void theSidesRunFromCornerToCorner_andTheLastBackToTheFirst() {
        assertThat(Polygon.edges(TRIANGLE)).containsExactly(new Segment(0, 0, 90, 0), new Segment(90, 0, 0, 30),
                new Segment(0, 30, 0, 0));
        assertThat(Polygon.edge(TRIANGLE, 2)).isEqualTo(new Segment(0, 30, 0, 0));
    }
}
