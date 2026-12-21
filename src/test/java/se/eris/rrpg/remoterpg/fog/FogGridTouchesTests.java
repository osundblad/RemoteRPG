package se.eris.rrpg.remoterpg.fog;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.util.Random;

import static org.assertj.core.api.Assertions.assertThat;

/** Whether a polygon has any set cell in it, on a board of cells of 14 pixels. */
class FogGridTouchesTests {

    private static final double[] ROOM = {350, 350, 700, 350, 700, 700, 350, 700};

    private static FogGrid seen(double x1, double y1, double x2, double y2) {
        FogGrid grid = FogGrid.empty(0, 0, 1400, 1400);
        grid.addPolygon(new double[]{x1, y1, x2, y1, x2, y2, x1, y2}, (x1 + x2) / 2, (y1 + y2) / 2, 5_000);
        return grid;
    }

    /**
     * On a board of 47 px cells a cell counts alone when its center is {@value FogGrid#WELL_INSIDE} base cells (10.5 px)
     * inside the floor, as on a board of base cells: a floor 60 px wide has such a cell, unseen, so the seen cell whose
     * center lies 1.5 px inside its edge does not make it known.
     */
    @Test
    void howFarInsideIsMeasuredInWorldPixels_onACoarseGridToo() {
        FogGrid grid = FogGrid.empty(0, 0, 14_000, 14_000);
        grid.addPolygon(new double[]{0, 0, 1060, 0, 1060, 2000, 0, 2000}, 500, 1000, 5_000);
        assertThat(grid.cell()).isEqualTo(47);
        assertThat(grid.at(1057.5, 1200)).isTrue();

        assertThat(grid.touches(new double[]{1056, 1000, 1116, 1000, 1116, 1400, 1056, 1400})).isFalse();
        assertThat(grid.touches(new double[]{1040, 1000, 1116, 1000, 1116, 1400, 1040, 1400})).isTrue();
    }

    @Test
    void aSetCellInThePolygonIsEnough_whereverItIs() {
        assertThat(seen(500, 500, 530, 530).touches(ROOM)).isTrue();
        assertThat(seen(660, 660, 1000, 1000).touches(ROOM)).isTrue();
        assertThat(FogGrid.empty(0, 0, 1400, 1400).touches(ROOM)).isFalse();
        assertThat(seen(0, 0, 1400, 1400).touches(ROOM)).isTrue();
    }

    /** Walls on half squares (35 pixels) run through the middle of cells, and a token sees the cell it stands in. */
    @ParameterizedTest
    @ValueSource(doubles = {315, 350, 385, 420})
    void whatIsSeenInTheNextRoomIsNotEnough(double wall) {
        FogGrid grid = seen(0, 0, wall, 1400);
        // A token pressed against the wall, the cell it stands in reaching over it.
        grid.addPolygon(new double[]{wall - 1, 500, wall, 500, wall, 501}, wall - 0.5, 500, 1);

        assertThat(grid.touches(new double[]{wall, 350, 1000, 350, 1000, 700, wall, 700})).isFalse();
        assertThat(grid.touches(new double[]{wall - 70, 350, 1000, 350, 1000, 700, wall - 70, 700})).isTrue();
    }

    @Test
    void whatLiesInTheBendOfAPolygonIsNotInIt() {
        double[] bent = {100, 100, 1000, 100, 1000, 300, 300, 300, 300, 1000, 100, 1000};

        assertThat(seen(400, 400, 900, 900).touches(bent)).isFalse();
        assertThat(seen(500, 180, 530, 210).touches(bent)).isTrue();
        assertThat(seen(180, 900, 210, 930).touches(bent)).isTrue();
    }

    @Test
    void aPolygonTooThinToHaveCellsWellInsideIsAskedByThoseInIt_andATinyOneByItsCorners() {
        double[] thin = {350, 350, 700, 350, 700, 366, 350, 366};
        assertThat(seen(500, 340, 560, 380).touches(thin)).isTrue();
        assertThat(seen(500, 400, 560, 480).touches(thin)).isFalse();

        double[] tiny = {352, 352, 355, 352, 355, 355};
        assertThat(seen(340, 340, 400, 400).touches(tiny)).isTrue();
        assertThat(seen(380, 380, 400, 400).touches(tiny)).isFalse();
    }

    @Test
    void aPolygonOutsideTheBoardIsNotTouched_andOnePartlyOutsideByWhatIsOnIt() {
        assertThat(seen(0, 0, 1400, 1400).touches(new double[]{2000, 0, 2100, 0, 2100, 100})).isFalse();
        assertThat(seen(0, 0, 1400, 1400).touches(new double[]{-700, -700, 700, -700, 700, 700, -700, 700})).isTrue();
        assertThat(seen(700, 700, 1400, 1400).touches(new double[]{-700, -700, 600, -700, 600, 600, -700, 600}))
                .isFalse();
    }

    /** A cell whose center is in the polygon and a cell and a half from every edge is seen; one outside never is. */
    @ParameterizedTest
    @ValueSource(longs = {1, 2, 3, 4, 5, 6, 7, 8, 9, 10})
    void aSingleSetCellCountsWhenItIsWellInside(long seed) {
        Random random = new Random(seed);
        double[] polygon = new double[16];
        for (int i = 0; i < 8; i++) {
            double r = 150 + random.nextDouble() * 400;
            polygon[2 * i] = 700 + Math.cos(i * Math.PI / 4) * r;
            polygon[2 * i + 1] = 700 + Math.sin(i * Math.PI / 4) * r;
        }
        for (int i = 0; i < 300; i++) {
            double x = random.nextInt(100) * 14 + 7;
            double y = random.nextInt(100) * 14 + 7;
            FogGrid grid = FogGrid.empty(0, 0, 1400, 1400);
            grid.addPolygon(new double[]{x - 1, y - 1, x + 1, y - 1, x + 1, y + 1, x - 1, y + 1}, x, y, 2);
            double edge = offEdge(polygon, x, y);
            if (!Visibility.contains(polygon, x, y) || edge < 10) {
                assertThat(grid.touches(polygon)).isFalse();
            } else if (edge > 11) {
                assertThat(grid.touches(polygon)).isTrue();
            }
        }
    }

    private static double offEdge(double[] polygon, double x, double y) {
        double nearest = Double.POSITIVE_INFINITY;
        for (int i = 0, j = polygon.length - 2; i < polygon.length; j = i, i += 2) {
            nearest = Math.min(nearest, new Segment(polygon[j], polygon[j + 1], polygon[i], polygon[i + 1])
                    .distanceTo(x, y));
        }
        return nearest;
    }

    /** As many floors as a map may have, with nothing explored in any: all of each is looked at. */
    @Test
    void manyFloorsAreQuick() {
        FogGrid grid = seen(0, 0, 20_000, 10);
        double[] circle = new double[80];
        long started = System.nanoTime();
        for (int floor = 0; floor < 500; floor++) {
            for (int i = 0; i < 40; i++) {
                circle[2 * i] = 700 + floor % 25 * 20 + Math.cos(i * Math.PI / 20) * 350;
                circle[2 * i + 1] = 700 + Math.sin(i * Math.PI / 20) * 350;
            }
            assertThat(grid.touches(circle)).isFalse();
        }
        long ms = (System.nanoTime() - started) / 1_000_000;
        System.out.printf("500 floors of 40 corners looked at for what is explored: %d ms%n", ms);
        assertThat(ms).isLessThan(5_000);
    }
}
