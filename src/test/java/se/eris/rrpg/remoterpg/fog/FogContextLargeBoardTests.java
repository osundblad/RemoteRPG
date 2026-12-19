package se.eris.rrpg.remoterpg.fog;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.GridShape;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.WallDto;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * On a board large enough for cells of 47 px (14,000 px square) the players know of doors and darkness no further past
 * explored territory than on a board of base cells: the allowances are world pixels, not cells.
 */
class FogContextLargeBoardTests {

    private static final int LARGE = 14_000;

    /** Explored from {@code top} down, over the whole width of a board {@code size} square. */
    private static FogGrid exploredFrom(double top, int size) {
        FogGrid explored = FogGrid.empty(0, 0, size, size);
        explored.addPolygon(new double[]{0, top, size, top, size, size, 0, size}, size / 2.0, (top + size) / 2, 50_000);
        return explored;
    }

    private static FogContext fog(FogGrid explored, SeenWalls seenWalls) {
        return new FogContext(true, explored.emptied(), explored, seenWalls, "", null, GridShape.SQUARES);
    }

    private static WallDto door(double y) {
        return new WallDto(UUID.randomUUID(), 900, y, 970, y, WallKind.DOOR, false, false, null);
    }

    /** A door 32 px above explored territory, which starts with the cell from y 1081 (its centre at 1104.5). */
    @Test
    void aDoorACellPastExploredTerritoryStaysUnknown() {
        FogGrid explored = exploredFrom(1082, LARGE);
        assertThat(explored.cell()).isEqualTo(47);
        WallDto door = door(1050);

        assertThat(fog(explored, SeenWalls.none()).playerView(door, List.of(door))).isNull();
        assertThat(fog(exploredFrom(1040, LARGE), SeenWalls.none()).playerView(door, List.of(door))).isEqualTo(door);
    }

    /** Growing a board to cells of 47 px does not make known a door 28 px past explored territory. */
    @Test
    void growingABoardMakesNoDoorPastExploredTerritoryKnown() {
        FogGrid explored = exploredFrom(1078, 3500);
        WallDto door = door(1050);
        assertThat(fog(explored, SeenWalls.none()).playerView(door, List.of(door))).isNull();

        FogGrid grown = explored.movedTo(0, 0, LARGE, LARGE);

        assertThat(grown.cell()).isEqualTo(47);
        assertThat(fog(grown, SeenWalls.none()).playerView(door, List.of(door))).isNull();
    }

    /**
     * A closed door at y 1100 seen from above: the cell it runs through (1081 to 1128) has its centre behind it, in
     * its own shadow, and so do the points a base cell to either side; that a PC looked at it makes it known.
     */
    @Test
    void aDoorInItsOwnShadowOnACoarseGridIsKnownOnceAPcHasLookedAtIt() {
        FogGrid explored = FogGrid.empty(0, 0, LARGE, LARGE);
        explored.addPolygon(new double[]{0, 0, LARGE, 0, LARGE, 1100, 0, 1100}, 935, 900, 50_000);
        WallDto door = door(1100);
        SeenWalls looked = SeenWalls.none();
        looked.mark(door.id(), door.length(), 0, 1);

        assertThat(fog(explored, SeenWalls.none()).playerView(door, List.of(door))).isNull();
        assertThat(fog(explored, looked).playerView(door, List.of(door))).isEqualTo(door);
    }

    private static MapObjectDto darkness(double y) {
        return new MapObjectDto(UUID.randomUUID(), "Dark", null, null, 1000, y, 2, 2, 0, false, true, false, true, 0,
                null, 0, 1, null, false, null);
    }

    /**
     * A round darkness 140 px across with its top edge at y 1125, 30 px below explored territory (to 1095, whose last
     * cell, 1034 to 1081, ends before it): unknown; with territory explored to 1120 it is known.
     */
    @Test
    void darknessACellPastExploredTerritoryStaysUnknown() {
        FogGrid explored = FogGrid.empty(0, 0, LARGE, LARGE);
        explored.addPolygon(new double[]{0, 0, LARGE, 0, LARGE, 1095, 0, 1095}, 1000, 500, 50_000);
        FogGrid further = FogGrid.empty(0, 0, LARGE, LARGE);
        further.addPolygon(new double[]{0, 0, LARGE, 0, LARGE, 1120, 0, 1120}, 1000, 500, 50_000);
        MapObjectDto dark = darkness(1195);

        assertThat(fog(explored, SeenWalls.none()).objectVisible(dark)).isFalse();
        assertThat(fog(further, SeenWalls.none()).objectVisible(dark)).isTrue();
    }
}
