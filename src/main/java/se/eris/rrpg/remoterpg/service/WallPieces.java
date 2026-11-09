package se.eris.rrpg.remoterpg.service;

import se.eris.rrpg.remoterpg.fog.Segment;

import java.util.ArrayList;
import java.util.List;

/**
 * Cuts a wall where other walls, doors and windows cross or touch it, for erasing only the stretch between two
 * crossings. The frontend's {@code wallPieceAt} mirrors this to highlight the stretch.
 */
final class WallPieces {

    /** How close (in board pixels) another segment has to come to count as touching a wall. */
    static final double TOLERANCE = 0.5;

    private WallPieces() {
    }

    /**
     * The stretch of {@code wall} around the point on it nearest to (px, py), between the closest crossings on either
     * side, as fractions along the wall: {@code [from, to]} with 0 at its start and 1 at its end.
     */
    static double[] pieceAt(Segment wall, List<Segment> others, double px, double py) {
        double dx = wall.x2() - wall.x1();
        double dy = wall.y2() - wall.y1();
        double length = Math.hypot(dx, dy);
        if (length == 0) {
            return new double[]{0, 1};
        }
        double tolerance = TOLERANCE / length;
        List<Double> cuts = new ArrayList<>(List.of(0.0, 1.0));
        for (Segment other : others) {
            for (double t : cutsBy(wall, other, length)) {
                if (t > tolerance && t < 1 - tolerance) {
                    cuts.add(t);
                }
            }
        }
        cuts.sort(Double::compare);
        double at = Math.clamp(((px - wall.x1()) * dx + (py - wall.y1()) * dy) / (length * length), 0.0, 1.0);
        double from = 0;
        for (double t : cuts) {
            if (t < 1 && t <= at) {
                from = t;
            }
        }
        double start = from;
        double to = cuts.stream().filter(t -> t > start).findFirst().orElse(1.0);
        return new double[]{from, to};
    }

    /** The point {@code t} of the way along {@code wall}. */
    static double[] pointAt(Segment wall, double t) {
        return new double[]{wall.x1() + t * (wall.x2() - wall.x1()), wall.y1() + t * (wall.y2() - wall.y1())};
    }

    /** Where along {@code wall} (0 at its start, 1 at its end) {@code other} crosses or touches it. */
    private static List<Double> cutsBy(Segment wall, Segment other, double length) {
        double rx = wall.x2() - wall.x1();
        double ry = wall.y2() - wall.y1();
        double sx = other.x2() - other.x1();
        double sy = other.y2() - other.y1();
        double qx = other.x1() - wall.x1();
        double qy = other.y1() - wall.y1();
        double otherLength = Math.hypot(sx, sy);
        if (otherLength == 0) {
            return List.of();
        }
        double denominator = rx * sy - ry * sx;
        if (Math.abs(denominator) > 1e-9 * length * otherLength) {
            double t = (qx * sy - qy * sx) / denominator;
            double u = (qx * ry - qy * rx) / denominator;
            double slackT = TOLERANCE / length;
            double slackU = TOLERANCE / otherLength;
            return t >= -slackT && t <= 1 + slackT && u >= -slackU && u <= 1 + slackU ? List.of(t) : List.of();
        }
        // Parallel: only a segment on the same line can touch, and then its ends cut the wall.
        if (Math.abs(qx * ry - qy * rx) / length > TOLERANCE) {
            return List.of();
        }
        return List.of(along(wall, other.x1(), other.y1(), length), along(wall, other.x2(), other.y2(), length));
    }

    private static double along(Segment wall, double x, double y, double length) {
        return ((x - wall.x1()) * (wall.x2() - wall.x1()) + (y - wall.y1()) * (wall.y2() - wall.y1()))
                / (length * length);
    }
}
