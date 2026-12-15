package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import se.eris.rrpg.remoterpg.domain.GridPlacement.Piece;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * When the GM changes a map's grid, its PCs and NPCs move into the new one: each where it would land, or to the
 * nearest place where it fits when another took that; big ones first; nothing moves when tokens may go anywhere.
 */
class GridPlacementTests {

    private static final GridShape HEX = GridShape.HEX_POINTY;

    @Test
    void nothingMovesWhenTokensMayGoAnywhere() {
        assertThat(GridPlacement.settle(HEX, TokenSnap.FREE, List.of(piece(35, 35, 1), piece(35, 35, 1)))).isEmpty();
    }

    @Test
    void aTokenOnSquaresMovesIntoTheHexItLandsIn_andOneAlreadyThereStays() {
        BoardPoint middle = Hexes.centre(HEX, new Hexes.Hex(2, 1));
        Piece square = piece(105, 105, 1);
        Piece already = piece(middle.x(), middle.y(), 1);

        Map<UUID, BoardPoint> moved = GridPlacement.settle(HEX, TokenSnap.GRID, List.of(square, already));

        assertThat(moved).containsOnlyKeys(square.id());
        assertThat(moved.get(square.id())).isEqualTo(TokenSnap.GRID.snap(HEX, 105, 105, 1));
    }

    @Test
    void twoTokensLandingInOneHex_theSecondGoesToTheNearestFreeOne() {
        Piece first = piece(30, 30, 1);
        Piece second = piece(40, 36, 1);

        Map<UUID, BoardPoint> moved = GridPlacement.settle(HEX, TokenSnap.GRID, List.of(second, first));

        BoardPoint shared = Hexes.centre(HEX, Hexes.at(HEX, 30, 30));
        assertThat(moved.get(first.id())).isEqualTo(shared);
        BoardPoint other = moved.get(second.id());
        Hexes.Hex otherHex = Hexes.at(HEX, other.x(), other.y());
        assertThat(otherHex.steps(Hexes.at(HEX, 30, 30))).isOne();
        assertThat(other).isEqualTo(Hexes.centre(HEX, otherHex));
    }

    @Test
    void theTokensThePlayersKnowSettleFirst_evenABigHiddenOneMovesOutOfTheirWay() {
        BoardPoint corner = Hexes.nearestCorner(HEX, 140, 140);
        Piece known = piece(corner.x() + 1, corner.y() + 1, 1);
        Piece hidden = piece(corner.x(), corner.y(), 2);

        Map<UUID, BoardPoint> moved = GridPlacement.settle(HEX, TokenSnap.GRID, List.of(known), List.of(hidden));

        BoardPoint knownAt = moved.get(known.id());
        assertThat(knownAt).isEqualTo(TokenSnap.GRID.snap(HEX, known.x(), known.y(), 1));
        BoardPoint hiddenAt = moved.get(hidden.id());
        assertThat(Hexes.footprint(HEX, hiddenAt.x(), hiddenAt.y(), 2))
                .doesNotContain(Hexes.at(HEX, knownAt.x(), knownAt.y()));
    }

    @Test
    void aBigTokenKeepsItsPlace_andASmallOneInItsWayMovesOut() {
        BoardPoint corner = Hexes.nearestCorner(HEX, 140, 140);
        Piece small = piece(corner.x() + 1, corner.y() + 1, 1);
        Piece big = piece(corner.x(), corner.y(), 2);

        Map<UUID, BoardPoint> moved = GridPlacement.settle(HEX, TokenSnap.GRID, List.of(small, big));

        assertThat(moved).doesNotContainKey(big.id());
        BoardPoint smallAt = moved.get(small.id());
        assertThat(Hexes.footprint(HEX, corner.x(), corner.y(), 2))
                .doesNotContain(Hexes.at(HEX, smallAt.x(), smallAt.y()));
    }

    @Test
    void backOnSquaresTokensLandOnHalfSquaresUnderHalf() {
        Piece token = piece(Hexes.RADIUS, 35, 1);

        Map<UUID, BoardPoint> moved = GridPlacement.settle(GridShape.SQUARES, TokenSnap.HALF, List.of(token));

        assertThat(moved.get(token.id())).isEqualTo(new BoardPoint(35, 35));
    }

    @Test
    void onSquaresTwoTokensOnOneSquare_theSecondGoesNextToIt() {
        Piece first = piece(30, 30, 1);
        Piece second = piece(40, 40, 1);

        Map<UUID, BoardPoint> moved = GridPlacement.settle(GridShape.SQUARES, TokenSnap.GRID, List.of(first, second));

        assertThat(moved.get(first.id())).isEqualTo(new BoardPoint(35, 35));
        BoardPoint next = moved.get(second.id());
        assertThat(Math.abs(next.x() - 35) + Math.abs(next.y() - 35)).isEqualTo(70);
    }

    @ParameterizedTest
    @EnumSource(GridShape.class)
    void noTwoTokensShareASquareOrHexAfterwards(GridShape shape) {
        Random random = new Random(16);
        double[] sizes = {0.5, 1, 1, 1, 2, 3, 4};
        List<Piece> pieces = new ArrayList<>();
        for (int i = 0; i < 40; i++) {
            double size = sizes[random.nextInt(sizes.length)];
            pieces.add(piece(random.nextDouble() * 1800, random.nextDouble() * 1400, size));
        }

        Map<UUID, BoardPoint> moved = GridPlacement.settle(shape, TokenSnap.GRID, pieces);

        Set<List<Integer>> taken = new HashSet<>();
        for (Piece piece : pieces) {
            BoardPoint at = moved.getOrDefault(piece.id(), new BoardPoint(piece.x(), piece.y()));
            assertThat(TokenSnap.GRID.snap(shape, at.x(), at.y(), piece.size())).isEqualTo(at);
            for (List<Integer> cell : GridPlacement.cells(shape, at, piece.size())) {
                assertThat(taken.add(cell)).as("%s shares %s", piece, cell).isTrue();
            }
        }
    }

    private static Piece piece(double x, double y, double size) {
        return new Piece(UUID.randomUUID(), x, y, size);
    }
}
