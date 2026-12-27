package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import se.eris.rrpg.remoterpg.domain.Hexes.Hex;

import java.util.HashSet;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

/** How the hexes of a travel map are numbered, and which of two neighbors what lies between them belongs to. */
class TravelGridTests {

    @ParameterizedTest
    @EnumSource(value = GridShape.class, names = "SQUARES", mode = EnumSource.Mode.EXCLUDE)
    void everyHexHasItsNumber_andLiesOnTheMap(GridShape shape) {
        TravelGrid grid = new TravelGrid(shape, 7, 6);
        for (int index = 0; index < grid.size(); index++) {
            assertThat(grid.index(grid.hex(index))).isEqualTo(index);
            for (BoardPoint corner : Hexes.corners(shape, grid.hex(index))) {
                assertThat(corner.x()).isBetween(-0.001, grid.width() + 0.001);
                assertThat(corner.y()).isBetween(-0.001, grid.height() + 0.001);
            }
        }
    }

    @ParameterizedTest
    @EnumSource(value = GridShape.class, names = "SQUARES", mode = EnumSource.Mode.EXCLUDE)
    void theFirstRowIsTheTopOne_fromTheLeft(GridShape shape) {
        TravelGrid grid = new TravelGrid(shape, 7, 6);
        BoardPoint first = Hexes.center(shape, grid.hex(0));
        BoardPoint second = Hexes.center(shape, grid.hex(1));
        BoardPoint below = Hexes.center(shape, grid.hex(7));
        assertThat(second.x()).isGreaterThan(first.x() + 50);
        assertThat(below.y()).isGreaterThan(first.y() + 50);
        assertThat(Math.abs(below.x() - first.x())).isLessThan(36);
    }

    @ParameterizedTest
    @EnumSource(value = GridShape.class, names = "SQUARES", mode = EnumSource.Mode.EXCLUDE)
    void whatLiesBetweenTwoNeighborsBelongsToOneOfThem(GridShape shape) {
        TravelGrid grid = new TravelGrid(shape, 7, 6);
        Set<Set<Integer>> sides = new HashSet<>();
        int neighbors = 0;
        for (int index = 0; index < grid.size(); index++) {
            neighbors += (int) grid.hex(index).neighbors().stream().filter(hex -> grid.index(hex) >= 0).count();
            for (int direction = 0; direction < 3; direction++) {
                int next = grid.next(index, direction);
                if (next >= 0) {
                    assertThat(grid.hex(index).steps(grid.hex(next))).isEqualTo(1);
                    assertThat(sides.add(Set.of(index, next))).isTrue();
                }
            }
        }
        assertThat(sides).hasSize(neighbors / 2);
    }

    @Test
    void aHexPastTheEdgeHasNoNumber() {
        TravelGrid grid = new TravelGrid(GridShape.HEX_POINTY, 7, 6);
        assertThat(grid.index(new Hex(-1, 0))).isEqualTo(-1);
        assertThat(grid.index(new Hex(0, -1))).isEqualTo(-1);
        assertThat(grid.index(new Hex(7, 0))).isEqualTo(-1);
        assertThat(grid.index(new Hex(0, 6))).isEqualTo(-1);
    }
}
