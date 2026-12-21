package se.eris.rrpg.remoterpg.fog;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.BoardPoint;
import se.eris.rrpg.remoterpg.domain.GridShape;
import se.eris.rrpg.remoterpg.domain.Hexes;
import se.eris.rrpg.remoterpg.domain.TokenType;

import static org.assertj.core.api.Assertions.assertThat;

/** On a hex map an NPC is seen while the middle of any of its hexes is, not of the squares it would take. */
class FogContextHexTests {

    @Test
    void aBigNpcIsSeenWhileTheMiddleOfOneOfItsHexesIs() {
        GridShape shape = GridShape.HEX_FLAT;
        BoardPoint corner = Hexes.nearestCorner(shape, 400, 400);
        Hexes.Hex seenHex = Hexes.footprint(shape, corner.x(), corner.y(), 2).getFirst();
        BoardPoint middle = Hexes.center(shape, seenHex);

        assertThat(context(shape, middle).tokenVisible(TokenType.NPC, true, corner.x(), corner.y(), 2)).isTrue();
        assertThat(context(GridShape.SQUARES, middle).tokenVisible(TokenType.NPC, true, corner.x(), corner.y(), 2))
                .isFalse();
        assertThat(context(shape, middle).tokenVisible(TokenType.NPC, true, corner.x() + 300, corner.y(), 2))
                .isFalse();
    }

    /** A context in which only a small patch around {@code seen} is visible. */
    private static FogContext context(GridShape shape, BoardPoint seen) {
        FogGrid visible = FogGrid.empty(0, 0, 1400, 1400);
        double x = seen.x();
        double y = seen.y();
        visible.addPolygon(new double[]{x - 5, y - 5, x + 5, y - 5, x + 5, y + 5, x - 5, y + 5}, x, y, 5_000);
        return new FogContext(true, visible, visible.copy(), SeenWalls.none(), "", null, shape);
    }
}
