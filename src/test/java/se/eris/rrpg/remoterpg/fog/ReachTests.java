package se.eris.rrpg.remoterpg.fog;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

class ReachTests {

    private static final double[] SQUARE = {0, 0, 400, 0, 400, 400, 0, 400};

    @Test
    void theViewEndsALittleBeyondTheLastKnownOne_orAtItsEdge() {
        FogGrid known = FogGrid.empty(0, 0, 400, 400);
        known.addPolygon(new double[]{0, 0, 300, 0, 300, 400, 0, 400}, 200, 200, 1_000);

        double[] cut = Reach.cut(SQUARE, 200, 200, 1_000, known);

        double right = 0;
        double left = 400;
        for (int i = 0; i + 1 < cut.length; i += 2) {
            right = Math.max(right, cut[i]);
            left = Math.min(left, cut[i]);
        }
        assertThat(right).isBetween(300.0, 300.0 + (Reach.BEYOND + 1) * known.cell());
        assertThat(left).isCloseTo(0, within(1e-9));
    }

    /**
     * On a board of 47 px cells the view goes on {@value Reach#BEYOND} base cells (35 px) beyond the last known cell,
     * as on a board of base cells, not {@value Reach#BEYOND} of its own cells.
     */
    @Test
    void howFarBeyondIsMeasuredInWorldPixels_onACoarseGridToo() {
        FogGrid known = FogGrid.empty(0, 0, 14_000, 14_000);
        known.addPolygon(new double[]{0, 0, 300, 0, 300, 400, 0, 400}, 200, 200, 1_000);
        assertThat(known.cell()).isEqualTo(47);
        assertThat(known.at(290, 200)).isFalse(); // the cell from 282 to 329 has its centre beyond 300

        double[] cut = Reach.cut(SQUARE, 200, 200, 1_000, known);

        double right = 0;
        for (int i = 0; i + 1 < cut.length; i += 2) {
            right = Math.max(right, cut[i]);
        }
        assertThat(right).isBetween(282.0, 282 + Reach.BEYOND * FogGrid.BASE_CELL);
    }

    @Test
    void theRadiusCutsItToo() {
        FogGrid known = FogGrid.empty(0, 0, 400, 400);
        known.addPolygon(SQUARE, 200, 200, 1_000);

        double[] cut = Reach.cut(SQUARE, 200, 200, 100, known);

        for (int i = 0; i + 1 < cut.length; i += 2) {
            assertThat(Math.hypot(cut[i] - 200, cut[i + 1] - 200)).isBetween(99.0, 100.1);
        }
    }

    @Test
    void nothingIsLeftWhenNothingIsKnown() {
        assertThat(Reach.cut(SQUARE, 200, 200, 1_000, FogGrid.empty(0, 0, 400, 400))).isEmpty();
    }
}
