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

    /** The corridor explored after a room from x 100 to 300, y 100 to 300: the box around it is a cell (14) wider. */
    @Test
    void whereMoreIsExploredIsTheBoxAroundTheNewCells() {
        FogGrid room = FogGrid.empty(0, 0, 1400, 1400);
        room.addPolygon(new double[]{100, 100, 300, 100, 300, 300, 100, 300}, 200, 200, 5_000);
        FogContext before = new FogContext(true, room.emptied(), room, SeenWalls.none(), "", null, GridShape.SQUARES);
        FogGrid both = room.copy();
        both.or(corridor().explored());
        FogContext after = new FogContext(true, room.emptied(), both, SeenWalls.none(), "", null, GridShape.SQUARES);
        assertThat(after.exploredSince(before)).isEqualTo(FogContext.Explored.MORE);

        Box more = after.moreExploredSince(before);

        assertThat(more.minX()).isBetween(600.0 - 2 * 14, 600.0);
        assertThat(more.maxX()).isBetween(700.0, 700.0 + 2 * 14);
        assertThat(more.minY()).isEqualTo(-14);
        assertThat(more.maxY()).isEqualTo(1400 + 14);
    }

    @Test
    void aDrawingReachesAPartOfTheBoardWhenALineOrItsOnlyPointComesIntoIt_endsOutsideOrNot() {
        Box part = new Box(600, 0, 700, 1400);

        assertThat(FogContext.strokeReaches(new double[]{100, 500, 1300, 500}, part)).as("across it").isTrue();
        assertThat(FogContext.strokeReaches(new double[]{100, 100, 300, 900, 1300, 1300}, part)).isTrue();
        assertThat(FogContext.strokeReaches(new double[]{650, 100}, part)).as("a dot in it").isTrue();
        assertThat(FogContext.strokeReaches(new double[]{650, 100, 1300, 100}, part)).isTrue();
        assertThat(FogContext.strokeReaches(new double[]{100, 500, 600, 500}, part)).as("touching its side").isTrue();

        assertThat(FogContext.strokeReaches(new double[]{100, 500, 500, 500}, part)).isFalse();
        assertThat(FogContext.strokeReaches(new double[]{100, 500, 500, 500, 500, 1300}, part)).isFalse();
        assertThat(FogContext.strokeReaches(new double[]{800, 100}, part)).as("a dot beside it").isFalse();
        assertThat(FogContext.strokeReaches(new double[]{100, 1500, 1300, 1500}, part)).as("below it").isFalse();
        assertThat(FogContext.strokeReaches(new double[]{}, part)).isFalse();
        assertThat(FogContext.strokeReaches(new double[]{650, 100, 1300, 100}, Box.of(new double[0])))
                .as("nothing to reach").isFalse();
    }

    @Test
    void thePlayersOwnDrawingsAndEveryDrawingWithoutFogAreKnown() {
        assertThat(corridor().strokeVisible(true, new double[]{100, 500, 500, 500})).isTrue();
        assertThat(FogContext.disabled().strokeVisible(false, new double[]{100, 500, 500, 500})).isTrue();
    }
}
