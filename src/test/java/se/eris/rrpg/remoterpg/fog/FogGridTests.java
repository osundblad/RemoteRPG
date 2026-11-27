package se.eris.rrpg.remoterpg.fog;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.util.ArrayList;
import java.util.List;
import java.util.Random;

import static org.assertj.core.api.Assertions.assertThat;

class FogGridTests {

    @Test
    void roundTripsThroughBytes() {
        FogGrid grid = FogGrid.empty(0, 0, 2100, 1400);
        grid.addPolygon(Visibility.polygon(300, 300, 140, List.of()), 300, 300, 140);

        FogGrid copy = FogGrid.fromBytes(0, 0, 2100, 1400, grid.toBytes());

        assertThat(copy.cardinality()).isEqualTo(grid.cardinality()).isPositive();
        assertThat(copy.at(300, 300)).isTrue();
        assertThat(copy.at(1500, 1000)).isFalse();
    }

    /** On a grid of 14-pixel cells with one set, at column 10 and row 3 (x 140 to 154, y 42 to 56). */
    @Test
    void aLineFindsASetCellItRunsThrough_atPointsAboutACellApart_bothEndsToo_movedByTheOffset() {
        FogGrid grid = FogGrid.empty(0, 0, 700, 700);
        grid.addPolygon(new double[]{140, 42, 154, 42, 154, 56, 140, 56}, 147, 49, 100);
        assertThat(grid.cardinality()).isOne();

        assertThat(grid.anyAlong(0, 49, 300, 49, 0, 0)).as("across it").isTrue();
        assertThat(grid.anyAlong(147, 49, 147, 49, 0, 0)).as("a line of no length, on it").isTrue();
        assertThat(grid.anyAlong(147, 49, 300, 49, 0, 0)).as("starting in it").isTrue();
        assertThat(grid.anyAlong(0, 49, 147, 49, 0, 0)).as("ending in it").isTrue();
        assertThat(grid.anyAlong(0, 49, 100, 49, 0, 0)).as("short of it").isFalse();
        assertThat(grid.anyAlong(0, 20, 300, 20, 0, 0)).as("above it").isFalse();
        assertThat(grid.anyAlong(0, 20, 300, 20, 0, 29)).as("above it, moved onto it").isTrue();
    }

    @Test
    void outsideTheBoardIsNeverSet() {
        FogGrid grid = FogGrid.empty(0, 0, 500, 500);
        grid.addPolygon(Visibility.polygon(10, 10, 200, List.of()), 10, 10, 200);

        assertThat(grid.at(-5, 10)).isFalse();
        assertThat(grid.at(10, 9999)).isFalse();
    }

    @Test
    void exploredAccumulatesWithOr() {
        FogGrid explored = FogGrid.empty(0, 0, 1000, 1000);
        FogGrid first = FogGrid.empty(0, 0, 1000, 1000);
        first.addPolygon(Visibility.polygon(200, 200, 100, List.of()), 200, 200, 100);
        FogGrid second = FogGrid.empty(0, 0, 1000, 1000);
        second.addPolygon(Visibility.polygon(800, 800, 100, List.of()), 800, 800, 100);

        explored.or(first);
        explored.or(second);

        assertThat(explored.at(200, 200)).isTrue();
        assertThat(explored.at(800, 800)).isTrue();
        assertThat(explored.at(500, 500)).isFalse();
    }

    @Test
    void aGridCanStartLeftOfAndAboveTheOriginalCorner() {
        FogGrid grid = FogGrid.empty(-140, -70, 1000, 1000);
        grid.addPolygon(Visibility.polygon(-100, -50, 30, List.of()), -100, -50, 30);

        assertThat(grid.at(-100, -50)).isTrue();
        assertThat(grid.at(-141, -50)).isFalse();
        assertThat(grid.at(500, 500)).isFalse();
    }

    @Test
    void movingToALargerBoardKeepsEveryCellExactly() {
        FogGrid grid = FogGrid.empty(0, 0, 2100, 1400);
        grid.addPolygon(Visibility.polygon(300, 300, 140, List.of()), 300, 300, 140);
        grid.addPolygon(Visibility.polygon(2090, 1390, 30, List.of()), 2090, 1390, 30);

        FogGrid moved = grid.movedTo(-210, -140, 2100 + 420, 1400 + 280);

        assertThat(moved.cell()).isEqualTo(grid.cell());
        assertThat(moved.cardinality()).isEqualTo(grid.cardinality());
        assertThat(moved.at(300, 300)).isTrue();
        assertThat(moved.at(2090, 1390)).isTrue();
        assertThat(moved.at(-100, -100)).isFalse();
    }

    @Test
    void hugeMapsGetCoarserCellsInsteadOfHugeBitmaps() {
        FogGrid grid = FogGrid.empty(0, 0, 20_000, 20_000);

        assertThat((long) grid.cols() * grid.rows()).isLessThanOrEqualTo(FogGrid.MAX_CELLS);
        assertThat(grid.cell()).isGreaterThan(FogGrid.BASE_CELL);
    }

    /**
     * The cells a polygon sets are exactly those whose centre {@link Visibility#contains} puts inside it and that lie
     * in the circle: checked one cell at a time, as the fill did before it worked a row at a time, on the fields of
     * vision of random rooms, with walls touching cell centres and running along rows.
     */
    @ParameterizedTest
    @ValueSource(longs = {1, 2, 3, 4, 5, 6, 7, 8, 9, 10})
    void setsTheCellsWhoseCentreIsInsideThePolygonAndTheCircle(long seed) {
        Random random = new Random(seed);
        double ox = 300 + random.nextInt(400);
        double oy = 300 + random.nextInt(400);
        double radius = 100 + random.nextInt(300);
        List<Segment> walls = new ArrayList<>();
        for (int i = 0; i < 40; i++) {
            double x = random.nextInt(1000);
            double y = random.nextInt(1000);
            if (i % 4 == 0) {
                walls.add(new Segment(x, 7 + 14 * random.nextInt(70), x + random.nextInt(200), 7 + 14 * random.nextInt(70)));
            } else if (i % 4 == 1) {
                double row = 7 + 14 * random.nextInt(70); // along a row of cell centres
                walls.add(new Segment(x, row, x + 50 + random.nextInt(200), row));
            } else {
                walls.add(new Segment(x, y, x + random.nextInt(300) - 150, y + random.nextInt(300) - 150));
            }
        }
        double[] polygon = Visibility.polygon(ox, oy, radius, walls);
        FogGrid grid = FogGrid.empty(0, 0, 1000, 1000);

        grid.addPolygon(polygon, ox, oy, radius);

        for (int row = 0; row < grid.rows(); row++) {
            for (int col = 0; col < grid.cols(); col++) {
                double cx = (col + 0.5) * grid.cell();
                double cy = (row + 0.5) * grid.cell();
                boolean expected = Visibility.contains(polygon, cx, cy)
                        && (cx - ox) * (cx - ox) + (cy - oy) * (cy - oy) <= radius * radius
                        || col == (int) Math.floor(ox / grid.cell()) && row == (int) Math.floor(oy / grid.cell());
                assertThat(grid.get(col, row)).as("cell %d, %d", col, row).isEqualTo(expected);
            }
        }
    }
}
