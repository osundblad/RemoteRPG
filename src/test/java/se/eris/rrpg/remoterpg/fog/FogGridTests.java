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
    void aGridCanStartLeftOfAndAboveTheOriginalCorner() {
        FogGrid grid = FogGrid.empty(-140, -70, 1000, 1000);
        grid.addPolygon(Visibility.polygon(-100, -50, 30, List.of()), -100, -50, 30);

        assertThat(grid.at(-100, -50)).isTrue();
        assertThat(grid.at(-141, -50)).isFalse();
        assertThat(grid.at(500, 500)).isFalse();
    }

    @Test
    void movingToALargerBoardKeepsEveryCellExactly() {
        FogGrid grid = FogGrid.empty(2100, 1400);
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
        FogGrid grid = FogGrid.empty(20_000, 20_000);

        assertThat((long) grid.cols() * grid.rows()).isLessThanOrEqualTo(FogGrid.MAX_CELLS);
        assertThat(grid.cell()).isGreaterThan(FogGrid.BASE_CELL);
    }
}
