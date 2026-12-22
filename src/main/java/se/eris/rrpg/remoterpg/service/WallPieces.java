package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.fog.Segment;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * Erasing parts of a wall: cuts it where other walls, doors and windows cross or touch it, for erasing only the stretch
 * between two crossings (the frontend's {@code wallPieceAt} mirrors this to highlight the stretch), and tells what is
 * left without the stretches erased.
 */
final class WallPieces {

    /** How close (in board pixels) another segment has to come to count as touching a wall. */
    static final double TOLERANCE = 0.5;

    /** The shortest piece (in board pixels) that stays as a wall. */
    private static final double MIN_LENGTH = 1;

    /** How far (in board pixels) a door's ends may be off a wall's line for the door to lie along it. */
    static final double ALONG_TOLERANCE = 2;

    private WallPieces() {
    }

    /**
     * The stretch of {@code wall} around the point on it nearest to (px, py), between the closest crossings on either
     * side, as fractions along the wall: {@code [from, to]} with 0 at its start and 1 at its end.
     */
    static double @NonNull [] pieceAt(Segment wall, List<Segment> others, double px, double py) {
        double length = wall.length();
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
        double at = Math.clamp(along(wall, px, py, length), 0.0, 1.0);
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

    /**
     * What is left of {@code wall} without the stretches in {@code erased}, each {@code [from, to]} as fractions along
     * it, in any order and overlapping or not. Pieces too short to be a wall go too.
     */
    static List<Segment> left(Segment wall, List<double[]> erased) {
        List<Segment> pieces = new ArrayList<>();
        double at = 0;
        for (double[] span : erased.stream().sorted(Comparator.comparingDouble(s -> s[0])).toList()) {
            addPiece(pieces, wall, at, span[0]);
            at = Math.max(at, span[1]);
        }
        addPiece(pieces, wall, at, 1);
        return pieces;
    }

    private static void addPiece(List<Segment> pieces, Segment wall, double from, double to) {
        if (from >= to) {
            return;
        }
        Segment piece = wall.between(from, to);
        if (piece.length() >= MIN_LENGTH) {
            pieces.add(piece);
        }
    }

    /**
     * The stretch of {@code wall} a door or window lies along, as fractions along the wall ({@code [from, to]}): both
     * its ends within {@link #ALONG_TOLERANCE} of the wall's line, and overlapping the wall by at least a piece's
     * length; null when it does not (a door that only crosses the wall, or lies beyond its ends).
     */
    static double @Nullable [] stretchUnder(Segment wall, Segment door) {
        double length = wall.length();
        if (length == 0) {
            return null;
        }
        for (double[] end : new double[][]{{door.x1(), door.y1()}, {door.x2(), door.y2()}}) {
            if (Math.abs(wall.side(end[0], end[1])) / length > ALONG_TOLERANCE) {
                return null;
            }
        }
        double a = along(wall, door.x1(), door.y1(), length);
        double b = along(wall, door.x2(), door.y2(), length);
        double from = Math.clamp(Math.min(a, b), 0.0, 1.0);
        double to = Math.clamp(Math.max(a, b), 0.0, 1.0);
        return (to - from) * length < MIN_LENGTH ? null : new double[]{from, to};
    }

    /** Where along {@code wall} (0 at its start, 1 at its end) {@code other} crosses or touches it. */
    private static @NonNull List<Double> cutsBy(Segment wall, Segment other, double length) {
        double rx = wall.x2() - wall.x1();
        double ry = wall.y2() - wall.y1();
        double sx = other.x2() - other.x1();
        double sy = other.y2() - other.y1();
        double qx = other.x1() - wall.x1();
        double qy = other.y1() - wall.y1();
        double otherLength = other.length();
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
        if (Math.abs(wall.side(other.x1(), other.y1())) / length > TOLERANCE) {
            return List.of();
        }
        return List.of(along(wall, other.x1(), other.y1(), length), along(wall, other.x2(), other.y2(), length));
    }

    /**
     * Where along {@code wall} (0 at its start, 1 at its end, beyond them past its ends) the point nearest
     * ({@code x}, {@code y}) on its line is, for a wall {@code length} long. It divides by {@code length * length}
     * rather than by the sum of squares {@link Segment#projection} divides by, which may differ in the last bit: the
     * cuts and the spot asked about are all found this way, so a spot on a cut compares equal to it.
     */
    private static double along(Segment wall, double x, double y, double length) {
        return ((x - wall.x1()) * (wall.x2() - wall.x1()) + (y - wall.y1()) * (wall.y2() - wall.y1()))
                / (length * length);
    }
}
