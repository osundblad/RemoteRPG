package se.eris.rrpg.remoterpg.dto;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/** Flat lists of points, read as stored and boxed for an archive. */
class PointsTests {

    @Test
    void readsThePointsAsStored() {
        assertThat(Points.parse("10.5,20,-3,4e2")).containsExactly(10.5, 20, -3, 400);
        assertThat(Points.parse("7")).containsExactly(7);
        assertThat(Points.parse("")).isEmpty();
        assertThat(Points.parse(null)).isEmpty();
    }

    @Test
    void boxesThePointsInOrder() {
        assertThat(Points.boxed(new double[]{1, 2, 3.5, -4})).containsExactly(1.0, 2.0, 3.5, -4.0);
        assertThat(Points.boxed(new double[0])).isEmpty();
    }
}
