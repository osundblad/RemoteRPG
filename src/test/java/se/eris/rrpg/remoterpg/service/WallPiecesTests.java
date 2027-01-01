package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import se.eris.rrpg.remoterpg.fog.Polyline;
import se.eris.rrpg.remoterpg.fog.Segment;

import java.util.ArrayList;
import java.util.List;
import java.util.Random;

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
    void aBentWallIsCutWhereItsLinesAre_asStraightWallsInTheirPlaceWouldBe() {
        Random random = new Random(7);
        for (int round = 0; round < 300; round++) {
            List<Segment> others = new ArrayList<>();
            for (int i = 0; i < 8; i++) {
                others.add(new Segment(random.nextInt(31) * 10, random.nextInt(11) * 10, random.nextInt(31) * 10,
                        random.nextInt(11) * 10));
            }
            // In the middle of its last line, 200 to 400 along it
            double x = 100 + random.nextInt(200) + 0.37;
            double[] alone = WallPieces.pieceAt(BENT.lines().getLast(), others, x, 100);
            double[] piece = WallPieces.pieceAt(BENT, others, x, 100);
            if (alone[0] > 0) {
                assertThat(piece[0]).isCloseTo(0.5 + alone[0] / 2, within(1e-9));
            }
            if (alone[1] < 1) {
                assertThat(piece[1]).isCloseTo(0.5 + alone[1] / 2, within(1e-9));
            }
        }
    }

    @Test
    void whatIsLeftOfABentWallKeepsItsBends() {
        assertThat(WallPieces.left(BENT, List.<double[]>of(new double[]{0.625, 0.75}))).containsExactly(
                Polyline.of(0, 0, new double[]{100, 0, 100, 100}, 150, 100),
                new Polyline(new Segment(200, 100, 300, 100)));
    }

    @Test
    void aDoorWithBothEndsOnABentWallCoversWhatIsBetweenThem_roundItsBends() {
        // From 40 before the first bend to 30 after it: 70 of the wall, and 50 straight across
        assertThat(WallPieces.stretchesUnder(BENT, new Segment(60, 0, 100, 30)))
                .singleElement().isEqualTo(new double[]{0.15, 0.325});
        assertThat(WallPieces.stretchesUnder(BENT, new Segment(100, 30, 60, 0)))
                .singleElement().isEqualTo(new double[]{0.15, 0.325});
        // A little beside the wall, as a hand puts it
        assertThat(WallPieces.stretchesUnder(BENT, new Segment(60, 1.5, 98.5, 30))).hasSize(1);
        assertThat(WallPieces.stretchesUnder(BENT, new Segment(60, 3, 100, 30))).isEmpty();
    }

    @Test
    void aDoorAcrossAPassageOfABentWallLeavesItsSidesAlone() {
        // Down one side of a passage, round its end and up the other
        Polyline passage = Polyline.of(0, 0, new double[]{0, 200, 70, 200}, 70, 0);
        assertThat(WallPieces.stretchesUnder(passage, new Segment(0, 50, 70, 50))).isEmpty();
        assertThat(WallPieces.stretchesUnder(passage, new Segment(0, 190, 70, 190))).hasSize(1); // its very end
    }

    @Test
    void aDoorInARingCoversTheShorterWayRound_overWhereItStartsToo() {
        Polyline ring = Polyline.of(50, 0, new double[]{100, 0, 100, 100, 0, 100, 0, 0}, 50, 0);

        List<double[]> overStart = WallPieces.stretchesUnder(ring, new Segment(20, 0, 80, 0));
        assertThat(overStart).hasSize(2);
        assertThat(WallPieces.left(ring, overStart)).singleElement().satisfies(left -> {
            assertThat(left.length()).isCloseTo(340, within(1e-9));
            assertThat(left.bends()).containsExactly(100, 0, 100, 100, 0, 100, 0, 0);
        });
        assertThat(WallPieces.stretchesUnder(ring, new Segment(100, 80, 80, 100))).singleElement()
                .satisfies(s -> assertThat((s[1] - s[0]) * 400).isCloseTo(40, within(1e-9)));
    }

    @Test
    void whatIsLeftOfARingRunsOnOverItsStart_unlessItWouldBendTooMuch() {
        Polyline ring = Polyline.of(50, 0, new double[]{100, 0, 100, 100, 0, 100, 0, 0}, 50, 0);
        assertThat(WallPieces.left(ring, List.<double[]>of(new double[]{0.425, 0.575}))).singleElement()
                .satisfies(left -> {
                    assertThat(left.lines().getFirst().x1()).isCloseTo(20, within(1e-9));
                    assertThat(left.bends()).containsExactly(0, 100, 0, 0, 50, 0, 100, 0, 100, 100);
                    assertThat(left.lines().getLast().x2()).isCloseTo(80, within(1e-9));
                });

        // Caves of many lines, whose lengths do not add up to the last decimal
        for (int lines = 20; lines < 60; lines++) {
            double[] bends = new double[2 * (lines - 1)];
            for (int i = 1; i < lines; i++) {
                bends[2 * i - 2] = Math.round(30000 + 10317 * Math.cos(2 * Math.PI * i / lines)) / 100.0;
                bends[2 * i - 1] = Math.round(30000 + 10317 * Math.sin(2 * Math.PI * i / lines)) / 100.0;
            }
            assertThat(WallPieces.left(Polyline.of(403.17, 300, bends, 403.17, 300),
                    List.<double[]>of(new double[]{0.31, 0.37}))).as("%d lines", lines).singleElement()
                    .satisfies(left -> assertThat(left.bends()).contains(403.17, 300));
        }

        double[] most = new double[2 * BoardValidation.MAX_BENDS];
        for (int i = 0; i < BoardValidation.MAX_BENDS; i++) {
            double angle = 2 * Math.PI * (i + 1) / (BoardValidation.MAX_BENDS + 1);
            most[2 * i] = 1000 * Math.cos(angle);
            most[2 * i + 1] = 1000 * Math.sin(angle);
        }
        // Cut within one of its lines, it keeps every bend, and its start would be one more
        double line = 1.0 / (BoardValidation.MAX_BENDS + 1);
        assertThat(WallPieces.left(Polyline.of(1000, 0, most, 1000, 0),
                List.<double[]>of(new double[]{100.3 * line, 100.7 * line}))).hasSize(2);
    }

    @Test
    void whatIsLeftOfABentWallEndsRightWhereTheDoorDoes() {
        Segment door = new Segment(60.02, 0.01, 99.99, 30.03);
        assertThat(WallPieces.leftBeside(door, BENT, WallPieces.stretchesUnder(BENT, door))).satisfiesExactly(
                before -> assertThat(before.lines().getLast()).isEqualTo(new Segment(0, 0, 60.02, 0.01)),
                after -> assertThat(after.lines().getFirst()).isEqualTo(new Segment(99.99, 30.03, 100, 100)));
    }

    @Test
    void whatIsLeftOfABentWallMeetsADoorThatEndsALittleBesideIt() {
        Segment door = new Segment(60, 0.5, 98.4, 30);
        assertThat(WallPieces.leftBeside(door, BENT, WallPieces.stretchesUnder(BENT, door))).satisfiesExactly(
                before -> assertThat(before.lines().getLast()).isEqualTo(new Segment(0, 0, 60, 0.5)),
                after -> assertThat(after.lines().getFirst()).isEqualTo(new Segment(98.4, 30, 100, 100)));
        // Its own start stays where it is, though the door is near it
        Segment atStart = new Segment(1.5, 0, 40, 0);
        assertThat(WallPieces.leftBeside(atStart, BENT, WallPieces.stretchesUnder(BENT, atStart)))
                .extracting(piece -> piece.lines().getFirst().x1()).containsExactly(0.0, 40.0);
    }

    @ParameterizedTest
    @CsvSource({"50.5, 0", "50.9, 0", "50, 0.5", "50, 1.9", "50.95, 1.95", "49.4, 0"})
    void whatIsLeftOfARingMeetsADoorThatEndsNearWhereItStarts(double x, double y) {
        Polyline ring = Polyline.of(50, 0, new double[]{100, 0, 100, 100, 0, 100, 0, 0}, 50, 0);
        Segment door = new Segment(x, y, 90, 0);
        assertThat(WallPieces.leftBeside(door, ring, WallPieces.stretchesUnder(ring, door))).singleElement()
                .satisfies(left -> {
                    assertThat(left.lines().getFirst().x1()).isEqualTo(90);
                    assertThat(left.lines().getLast().x2()).isEqualTo(x);
                    assertThat(left.lines().getLast().y2()).isEqualTo(y);
                });
    }

    @Test
    void aDoorCoversTheLineOfABentWallItLiesAlong() {
        assertThat(WallPieces.stretchesUnder(BENT, new Segment(150, 100, 200, 100)))
                .singleElement().isEqualTo(new double[]{0.625, 0.75});
        assertThat(WallPieces.stretchesUnder(BENT, new Segment(150, 50, 200, 50))).isEmpty();
    }
}
