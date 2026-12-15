package se.eris.rrpg.remoterpg.fog;

import se.eris.rrpg.remoterpg.domain.GridShape;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/** A GM's drawing is known to the players once any part of it lies in explored territory; theirs always are. */
class FogContextStrokeTests {

    /** A board of 1400 pixels square with a corridor from x 600 to 700 explored, top to bottom. */
    private static FogContext corridor() {
        FogGrid explored = FogGrid.empty(0, 0, 1400, 1400);
        explored.addPolygon(new double[]{600, 0, 700, 0, 700, 1400, 600, 1400}, 650, 700, 5_000);
        return new FogContext(true, FogGrid.empty(0, 0, 1400, 1400), explored, SeenWalls.none(), "", null,
                GridShape.SQUARES);
    }

    @Test
    void aLineAcrossAnExploredCorridorIsKnown_thoughBothItsEndsLieOutsideIt() {
        assertThat(corridor().strokeVisible(false, new double[]{100, 500, 1300, 500})).isTrue();
        assertThat(corridor().strokeVisible(false, new double[]{100, 100, 300, 900, 1300, 1300})).isTrue();
    }

    @Test
    void aDrawingWhollyOutsideExploredTerritoryIsNot() {
        assertThat(corridor().strokeVisible(false, new double[]{100, 500, 500, 500})).isFalse();
        assertThat(corridor().strokeVisible(false, new double[]{100, 500, 500, 500, 500, 1300})).isFalse();
        assertThat(corridor().strokeVisible(false, new double[]{800, 100})).isFalse();
    }

    @Test
    void aDrawingWithAPointInExploredTerritoryIsKnown() {
        assertThat(corridor().strokeVisible(false, new double[]{650, 100})).isTrue();
        assertThat(corridor().strokeVisible(false, new double[]{650, 100, 1300, 100})).isTrue();
    }

    @Test
    void thePlayersOwnDrawingsAndEveryDrawingWithoutFogAreKnown() {
        assertThat(corridor().strokeVisible(true, new double[]{100, 500, 500, 500})).isTrue();
        assertThat(FogContext.disabled().strokeVisible(false, new double[]{100, 500, 500, 500})).isTrue();
    }
}
