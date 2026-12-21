package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

/** Points on an object, kept where they lie on it while it is moved, turned and resized. */
class ObjectFrameTests {

    /** A house 4 by 2 squares (280 by 140 pixels) centered on (700, 350). */
    private final ObjectFrame house = new ObjectFrame(700, 350, 0, 4, 2);

    @Test
    void aPointIsKnownByWhereItLiesAcrossTheObject() {
        assertThat(house.toObject(840, 350)).containsExactly(new double[]{0.5, 0}, within(1e-9));
        assertThat(house.toObject(560, 280)).containsExactly(new double[]{-0.5, -0.5}, within(1e-9));
        assertThat(house.toBoard(0.25, 0.5)).containsExactly(new double[]{770, 420}, within(1e-9));
    }

    @ParameterizedTest
    @CsvSource({"0", "45", "90", "123.45", "270"})
    void turnedAnyWayAPointComesBackWhereItWas(double rotation) {
        ObjectFrame turned = new ObjectFrame(700, 350, rotation, 4, 2);
        double[] onObject = turned.toObject(790, 300);
        assertThat(turned.toBoard(onObject[0], onObject[1])).containsExactly(new double[]{790, 300}, within(1e-9));
    }

    @Test
    void turnedAQuarterClockwiseItsRightSideFacesDown() {
        ObjectFrame turned = new ObjectFrame(700, 350, 90, 4, 2);
        assertThat(turned.toBoard(0.5, 0)).containsExactly(new double[]{700, 490}, within(1e-9));
        assertThat(turned.toBoard(0, -0.5)).containsExactly(new double[]{770, 350}, within(1e-9));
    }

    @Test
    void aPointFollowsTheObjectMovedTurnedAndResized() {
        // The middle of the top side (700, 280) after a move to (1000, 500) and a quarter turn: its left side.
        assertThat(new ObjectFrame(1000, 500, 90, 4, 2).follow(house, 700, 280))
                .containsExactly(new double[]{1070, 500}, within(1e-9));
        // The top right corner of a house made twice as long stays its top right corner.
        assertThat(new ObjectFrame(700, 350, 0, 8, 2).follow(house, 840, 280))
                .containsExactly(new double[]{980, 280}, within(1e-9));
    }
}
