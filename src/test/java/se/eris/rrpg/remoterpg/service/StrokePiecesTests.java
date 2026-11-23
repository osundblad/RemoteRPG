package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Random;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.offset;

/** The cases are those of the frontend's {@code cutPolyline}, which mirrors this. */
class StrokePiecesTests {

    private static final double[] LINE = {0, 0, 100, 0};

    private static List<double[]> outside(double[] points, double reach, double... path) {
        return StrokePieces.outside(points, path, reach);
    }

    private static void assertPieces(List<double[]> pieces, double[]... expected) {
        assertThat(pieces).hasSize(expected.length);
        for (int i = 0; i < expected.length; i++) {
            assertThat(pieces.get(i)).containsExactly(expected[i], offset(1e-6));
        }
    }

    @Test
    void aClickInTheMiddleLeavesBothSides() {
        assertPieces(outside(LINE, 10, 50, 0), new double[]{0, 0, 40, 0}, new double[]{60, 0, 100, 0});
        assertPieces(outside(LINE, 10, 50, 6), new double[]{0, 0, 42, 0}, new double[]{58, 0, 100, 0});
    }

    @Test
    void aClickAtAnEndShortensIt() {
        assertPieces(outside(LINE, 10, 0, 0), new double[]{10, 0, 100, 0});
        assertPieces(outside(LINE, 10, 100, 0), new double[]{0, 0, 90, 0});
    }

    @Test
    void whatIsWithinReachGoesWhole() {
        assertPieces(outside(LINE, 60, 50, 0));
        assertPieces(outside(LINE, 5, 0, 0, 100, 0));
    }

    @Test
    void whatIsNotTouchedIsLeftAlone() {
        assertThat(outside(LINE, 10, 50, 11)).isNull();
        assertThat(outside(LINE, 10, 50, 10)).isNull(); // only grazed
        assertThat(outside(LINE, 10, 115, 0)).isNull();
        // Within the box around the path, but not near the path
        assertThat(outside(new double[]{90, 0, 100, 10}, 5, 0, 0, 100, 100)).isNull();
        assertThat(outside(new double[0], 10, 0, 0)).isNull();
    }

    @Test
    void aDotGoesWhole() {
        double[] dot = {50, 50};
        assertPieces(outside(dot, 10, 57, 50));
        assertPieces(outside(dot, 10, 0, 45, 100, 45));
        assertThat(outside(dot, 10, 61, 50)).isNull();
        assertPieces(outside(new double[]{50, 50, 50, 50}, 10, 57, 50));
    }

    @Test
    void aFastSweepCutsBetweenItsPoints() {
        assertPieces(outside(LINE, 10, 50, -200, 50, 200), new double[]{0, 0, 40, 0}, new double[]{60, 0, 100, 0});
        // A long step whose ends are far off the line, slanting over it: cut where it is within 10 of the line
        double half = 10 * Math.sqrt(2);
        assertPieces(outside(LINE, 10, -50, -100, 150, 100),
                new double[]{0, 0, 50 - half, 0}, new double[]{50 + half, 0, 100, 0});
    }

    @Test
    void aPathOfSeveralStepsCutsOneSegmentInSeveralPlaces() {
        assertPieces(outside(LINE, 5, 20, -50, 20, 50, 80, 50, 80, -50),
                new double[]{0, 0, 15, 0}, new double[]{25, 0, 75, 0}, new double[]{85, 0, 100, 0});
    }

    @Test
    void cornersOutsideTheCutAreKept_andThoseInsideGo() {
        double[] bent = {0, 0, 100, 0, 100, 100};
        assertPieces(outside(bent, 10, 50, 0), new double[]{0, 0, 40, 0}, new double[]{60, 0, 100, 0, 100, 100});
        assertPieces(outside(bent, 10, 100, 0), new double[]{0, 0, 90, 0}, new double[]{100, 10, 100, 100});
    }

    @Test
    void pointsDrawnTwiceDoNotBreakTheLine() {
        assertPieces(outside(new double[]{0, 0, 20, 0, 20, 0, 100, 0}, 10, 60, 0),
                new double[]{0, 0, 20, 0, 20, 0, 50, 0}, new double[]{70, 0, 100, 0});
    }

    @Test
    void crumbsGo() {
        assertPieces(outside(LINE, 10, 10.5, 0), new double[]{20.5, 0, 100, 0});
        assertPieces(outside(LINE, 10, 11, 0), new double[]{0, 0, 1, 0}, new double[]{21, 0, 100, 0});
    }

    /** Scribbles cut at random: no piece grows, and no point of any is left within reach of the path. */
    @Test
    void piecesNeverHaveMorePointsThanTheLine_andStayOutOfReach() {
        Random random = new Random(7);
        for (int round = 0; round < 500; round++) {
            double[] line = random.doubles(2 * (2 + random.nextInt(20)), 0, 200).toArray();
            double[] path = random.doubles(2 * (1 + random.nextInt(6)), 0, 200).toArray();
            List<double[]> pieces = StrokePieces.outside(line, path, 12);
            if (pieces == null) {
                continue;
            }
            for (double[] piece : pieces) {
                assertThat(piece.length).isBetween(4, line.length);
                for (int i = 0; i + 3 < piece.length; i += 2) {
                    for (double t = 0; t <= 1; t += 0.1) {
                        double x = piece[i] + t * (piece[i + 2] - piece[i]);
                        double y = piece[i + 1] + t * (piece[i + 3] - piece[i + 1]);
                        assertThat(distance(x, y, path)).isGreaterThan(12 - 0.01);
                    }
                }
            }
        }
    }

    private static double distance(double x, double y, double[] path) {
        double nearest = Math.hypot(x - path[0], y - path[1]);
        for (int i = 0; i + 3 < path.length; i += 2) {
            double dx = path[i + 2] - path[i];
            double dy = path[i + 3] - path[i + 1];
            double t = Math.clamp(((x - path[i]) * dx + (y - path[i + 1]) * dy) / (dx * dx + dy * dy), 0.0, 1.0);
            nearest = Math.min(nearest, Math.hypot(x - path[i] - t * dx, y - path[i + 1] - t * dy));
        }
        return nearest;
    }
}
