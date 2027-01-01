package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.fog.Polyline;
import se.eris.rrpg.remoterpg.fog.Segment;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

class WallPiecesTests {

    private static final Segment WALL = new Segment(0, 0, 400, 0);

    private static double[] pieceAt(List<Segment> others, double x, double y) {
        return WallPieces.pieceAt(WALL, others, x, y);
    }

    @Test
    void aWallNobodyCrossesIsOnePiece() {
        assertThat(pieceAt(List.of(), 120, 3)).containsExactly(0, 1);
        assertThat(pieceAt(List.of(new Segment(0, 50, 400, 50)), 120, 0)).containsExactly(0, 1); // parallel, apart
        assertThat(pieceAt(List.of(new Segment(100, 10, 100, 80)), 120, 0)).containsExactly(0, 1); // stops short
    }

    @Test
    void crossingsCutTheWallIntoPieces() {
        List<Segment> crossings = List.of(new Segment(100, -50, 100, 50), new Segment(300, -50, 300, 50));
        assertThat(pieceAt(crossings, 50, 0)).containsExactly(0, 0.25);
        assertThat(pieceAt(crossings, 200, 5)).containsExactly(0.25, 0.75);
        assertThat(pieceAt(crossings, 380, 0)).containsExactly(0.75, 1);
        // Beyond the end of the wall counts as its last piece.
        assertThat(pieceAt(crossings, 500, 0)).containsExactly(0.75, 1);
    }

    @Test
    void aWallEndingOnItCutsItButOneMeetingItsEndDoesNot() {
        assertThat(pieceAt(List.of(new Segment(200, 0, 200, 90)), 150, 0)).containsExactly(0, 0.5); // T-junction
        assertThat(pieceAt(List.of(new Segment(400, 0, 400, 90)), 150, 0)).containsExactly(0, 1); // corner
    }

    @Test
    void aDiagonalCutsWhereItCrosses() {
        double[] piece = pieceAt(List.of(new Segment(0, -100, 200, 100)), 300, 0);
        assertThat(piece[0]).isCloseTo(0.25, within(1e-9));
        assertThat(piece[1]).isEqualTo(1);
    }

    @Test
    void aDoorOnTheWallCutsItAtBothEnds() {
        List<Segment> door = List.of(new Segment(180, 0, 220, 0));
        assertThat(pieceAt(door, 200, 0)).containsExactly(0.45, 0.55);
        assertThat(pieceAt(door, 10, 0)).containsExactly(0, 0.45);
    }

    @Test
    void whatIsLeftIsWhatNoErasedStretchCovers() {
        List<double[]> erased = List.of(new double[]{0.5, 0.75}, new double[]{0.125, 0.25}, new double[]{0.2, 0.3},
                new double[]{0.21, 0.22});

        assertThat(WallPieces.left(WALL, erased)).containsExactly(new Segment(0, 0, 50, 0),
                new Segment(120, 0, 200, 0), new Segment(300, 0, 400, 0));
        assertThat(WallPieces.left(WALL, List.of(new double[]{0, 1}))).isEmpty();
        assertThat(WallPieces.left(WALL, List.of(new double[]{0.002, 0.999}))).isEmpty(); // under a pixel each
    }

    @Test
    void aDoorAlongAWallCoversItsStretch_clippedToTheWall() {
        assertThat(WallPieces.stretchUnder(WALL, new Segment(100, 0, 200, 0))).containsExactly(0.25, 0.5);
        assertThat(WallPieces.stretchUnder(WALL, new Segment(200, 1.5, 100, -1))).containsExactly(0.25, 0.5);
        assertThat(WallPieces.stretchUnder(WALL, new Segment(350, 0, 450, 0))).containsExactly(0.875, 1);
    }

    @Test
    void aDoorOffTheWallsLine_acrossIt_orBeyondItsEnds_coversNothing() {
        assertThat(WallPieces.stretchUnder(WALL, new Segment(100, 3, 200, 3))).isNull();
        assertThat(WallPieces.stretchUnder(WALL, new Segment(100, -50, 100, 50))).isNull();
        assertThat(WallPieces.stretchUnder(WALL, new Segment(400, 0, 480, 0))).isNull();
        assertThat(WallPieces.stretchUnder(new Segment(5, 5, 5, 5), new Segment(0, 0, 10, 0))).isNull();
    }

    /** 100 right, 100 down, 200 right: 400 long. */
    private static final Polyline BENT = Polyline.of(0, 0, new double[]{100, 0, 100, 100}, 300, 100);

    @Test
    void aBentWallIsCutByWhatCrossesIt_notByItsBends() {
        List<Segment> crossings = List.of(new Segment(50, -50, 50, 50), new Segment(200, 50, 200, 150));

        assertThat(WallPieces.pieceAt(BENT, crossings, 105, 50)).containsExactly(0.125, 0.75);
        assertThat(WallPieces.pieceAt(BENT, crossings, 10, 0)).containsExactly(0, 0.125);
        assertThat(WallPieces.pieceAt(BENT, crossings, 290, 100)).containsExactly(0.75, 1);
    }

    @Test
    void whatIsLeftOfABentWallKeepsItsBends() {
        assertThat(WallPieces.left(BENT, List.<double[]>of(new double[]{0.625, 0.75}))).containsExactly(
                Polyline.of(0, 0, new double[]{100, 0, 100, 100}, 150, 100),
                new Polyline(new Segment(200, 100, 300, 100)));
    }

    @Test
    void aDoorCoversTheLineOfABentWallItLiesAlong() {
        assertThat(WallPieces.stretchesUnder(BENT, new Segment(150, 100, 200, 100)))
                .singleElement().isEqualTo(new double[]{0.625, 0.75});
        assertThat(WallPieces.stretchesUnder(BENT, new Segment(150, 50, 200, 50))).isEmpty();
    }
}
