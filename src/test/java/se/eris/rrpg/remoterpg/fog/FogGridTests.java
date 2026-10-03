package se.eris.rrpg.remoterpg.fog;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class FogGridTests {

    @Test
    void roundTripsThroughBytes() {
        FogGrid grid = FogGrid.empty(2100, 1400);
        grid.addPolygon(Visibility.polygon(300, 300, 140, List.of()), 300, 300, 140);

        FogGrid copy = FogGrid.fromBytes(2100, 1400, grid.toBytes());

        assertThat(copy.cardinality()).isEqualTo(grid.cardinality()).isPositive();
        assertThat(copy.at(300, 300)).isTrue();
        assertThat(copy.at(1500, 1000)).isFalse();
    }

    @Test
    void outsideTheBoardIsNeverSet() {
        FogGrid grid = FogGrid.empty(500, 500);
        grid.addPolygon(Visibility.polygon(10, 10, 200, List.of()), 10, 10, 200);

        assertThat(grid.at(-5, 10)).isFalse();
        assertThat(grid.at(10, 9999)).isFalse();
    }

    @Test
    void exploredAccumulatesWithOr() {
        FogGrid explored = FogGrid.empty(1000, 1000);
        FogGrid first = FogGrid.empty(1000, 1000);
        first.addPolygon(Visibility.polygon(200, 200, 100, List.of()), 200, 200, 100);
        FogGrid second = FogGrid.empty(1000, 1000);
        second.addPolygon(Visibility.polygon(800, 800, 100, List.of()), 800, 800, 100);

        explored.or(first);
        explored.or(second);

        assertThat(explored.at(200, 200)).isTrue();
        assertThat(explored.at(800, 800)).isTrue();
        assertThat(explored.at(500, 500)).isFalse();
    }

    @Test
    void hugeMapsGetCoarserCellsInsteadOfHugeBitmaps() {
        FogGrid grid = FogGrid.empty(20_000, 20_000);

        assertThat((long) grid.cols() * grid.rows()).isLessThanOrEqualTo(FogGrid.MAX_CELLS);
        assertThat(grid.cell()).isGreaterThan(FogGrid.BASE_CELL);
    }
}
