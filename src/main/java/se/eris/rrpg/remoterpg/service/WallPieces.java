package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.fog.Polyline;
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

    /**
     * How many times as long as a door the wall between its ends may be for the door to take that stretch's place. Of a
     * wall that goes farther round, as a cave's from one side of a passage to the other, the door only joins two sides.
     */
    private static final double MOST_ROUND = 1.5;

    /** How near each other (in board pixels) two points are the same one, whatever rounding made of them. */
    private static final double SAME_POINT = 0.05;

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
     * As {@link #pieceAt(Segment, List, double, double)}, of a wall that may bend: the others cut it on any of its lines,
     * its bends do not.
     */
    static double @NonNull [] pieceAt(Polyline wall, List<Segment> others, double px, double py) {
        if (wall.lines().size() == 1) {
            return pieceAt(wall.lines().getFirst(), others, px, py);
        }
        double whole = wall.length();
        double tolerance = TOLERANCE / whole;
        double from = 0;
        double to = 1;
        double nearest = Double.POSITIVE_INFINITY;
        double at = 0;
        List<Double> cuts = new ArrayList<>();
        double start = 0;
        for (Segment line : wall.lines()) {
            double length = line.length();
            if (length == 0) {
                continue;
            }
            for (Segment other : others) {
                if (apart(line, other)) {
                    continue;
                }
                for (double t : cutsBy(line, other, length)) {
                    double cut = (start + t * length) / whole;
                    // A cut beyond the line's own end is of no spot of the wall; at a bend it is the bend
                    if (t >= -TOLERANCE / length && t <= 1 + TOLERANCE / length && cut > tolerance
                            && cut < 1 - tolerance) {
                        cuts.add(cut);
                    }
                }
            }
            double distance = line.distanceTo(px, py);
            if (distance < nearest) {
                nearest = distance;
                at = (start + line.along(px, py) * length) / whole;
            }
            start += length;
        }
        for (double cut : cuts) {
            if (cut <= at) {
                from = Math.max(from, cut);
            } else {
                to = Math.min(to, cut);
            }
        }
        return new double[]{from, to};
    }

    /** Whether the boxes round the two lines are too far apart for one to touch the other; much cheaper than the cuts. */
    private static boolean apart(Segment a, Segment b) {
        double slack = 4 * TOLERANCE;
        return Math.max(a.x1(), a.x2()) + slack < Math.min(b.x1(), b.x2())
                || Math.max(b.x1(), b.x2()) + slack < Math.min(a.x1(), a.x2())
                || Math.max(a.y1(), a.y2()) + slack < Math.min(b.y1(), b.y2())
                || Math.max(b.y1(), b.y2()) + slack < Math.min(a.y1(), a.y2());
    }

    /** What is left of a straight wall: see {@link #left(Polyline, List)}. */
    static List<Segment> left(Segment wall, List<double[]> erased) {
        return left(new Polyline(wall), erased).stream().map(piece -> piece.lines().getFirst()).toList();
    }

    /**
     * What is left of {@code wall} without the stretches in {@code erased}, each {@code [from, to]} as fractions along
     * it, in any order and overlapping or not. Pieces too short to be a wall go too. What is left of a ring runs on over
     * the point it starts from, which nobody sees, unless it would bend more than a wall may.
     */
    static List<Polyline> left(Polyline wall, List<double[]> erased) {
        List<Polyline> pieces = new ArrayList<>();
        double at = 0;
        for (double[] span : erased.stream().sorted(Comparator.comparingDouble(s -> s[0])).toList()) {
            addPiece(pieces, wall, at, span[0]);
            at = Math.max(at, span[1]);
        }
        addPiece(pieces, wall, at, 1);
        if (pieces.size() > 1 && isRing(wall)) {
            Segment start = wall.lines().getFirst();
            Polyline first = pieces.getFirst();
            Polyline last = pieces.getLast();
            // Worked out along the wall, the last one's end may be off in its last decimal
            boolean meet = Math.hypot(first.lines().getFirst().x1() - start.x1(),
                    first.lines().getFirst().y1() - start.y1()) < SAME_POINT
                    && Math.hypot(last.lines().getLast().x2() - start.x1(),
                    last.lines().getLast().y2() - start.y1()) < SAME_POINT;
            if (meet && first.lines().size() + last.lines().size() <= BoardValidation.MAX_BENDS + 1) {
                List<Segment> lines = new ArrayList<>(last.lines());
                Segment end = lines.removeLast();
                lines.add(new Segment(end.x1(), end.y1(), start.x1(), start.y1()));
                lines.addAll(first.lines());
                pieces.removeLast();
                pieces.set(0, new Polyline(lines));
            }
        }
        return pieces;
    }

    /** Whether the wall ends where it starts. */
    private static boolean isRing(Polyline wall) {
        Segment first = wall.lines().getFirst();
        Segment last = wall.lines().getLast();
        return wall.lines().size() > 1 && first.x1() == last.x2() && first.y1() == last.y2();
    }

    private static void addPiece(List<Polyline> pieces, Polyline wall, double from, double to) {
        if (from >= to) {
            return;
        }
        Polyline piece = wall.between(from, to);
        if (piece.length() >= MIN_LENGTH) {
            pieces.add(piece);
        }
    }

    /**
     * The stretches of a wall that may bend which a door or window takes the place of, as fractions along the whole
     * wall: the one between the door's ends when both are on the wall (see {@link #stretchBetween}), or else on each of
     * its lines as {@link #stretchUnder(Segment, Segment)} has it; none when it lies along none. The frontend's
     * {@code stretchesUnderDoor} mirrors this to mark them.
     */
    static @NonNull List<double[]> stretchesUnder(Polyline wall, Segment door) {
        double whole = wall.length();
        if (wall.lines().size() > 1) {
            List<double[]> between = stretchBetween(wall, door, whole);
            if (!between.isEmpty()) {
                return between;
            }
        }
        List<double[]> stretches = new ArrayList<>();
        double start = 0;
        for (Segment line : wall.lines()) {
            double length = line.length();
            double[] stretch = stretchUnder(line, door);
            if (stretch != null) {
                stretches.add(wall.lines().size() == 1 ? stretch : new double[]{
                        (start + stretch[0] * length) / whole, (start + stretch[1] * length) / whole});
            }
            start += length;
        }
        return stretches;
    }

    /**
     * The stretch of a wall that bends between the two ends of a door, both on the wall (within
     * {@link #ALONG_TOLERANCE}), unless the wall goes much farther round than the door ({@link #MOST_ROUND}). Of a ring
     * it is the shorter way round, in two parts when that runs over the point the ring starts from.
     */
    private static @NonNull List<double[]> stretchBetween(Polyline wall, Segment door, double whole) {
        double a = placeOn(wall, door.x1(), door.y1(), whole);
        double b = placeOn(wall, door.x2(), door.y2(), whole);
        if (Double.isNaN(a) || Double.isNaN(b)) {
            return List.of();
        }
        double from = Math.min(a, b);
        double to = Math.max(a, b);
        boolean overStart = isRing(wall) && to - from > 0.5;
        double length = (overStart ? 1 - (to - from) : to - from) * whole;
        if (length < MIN_LENGTH || length > MOST_ROUND * door.length()) {
            return List.of();
        }
        return overStart ? List.of(new double[]{0, from}, new double[]{to, 1})
                : List.<double[]>of(new double[]{from, to});
    }

    /** Where along the wall (0 to 1) the point is nearest to it; not a number when it is not on the wall. */
    private static double placeOn(Polyline wall, double x, double y, double whole) {
        double nearest = ALONG_TOLERANCE;
        double place = Double.NaN;
        double start = 0;
        for (Segment line : wall.lines()) {
            double distance = line.distanceTo(x, y);
            if (distance <= nearest && (Double.isNaN(place) || distance < nearest)) {
                nearest = distance;
                place = (start + line.along(x, y) * line.length()) / whole;
            }
            start += line.length();
        }
        return place;
    }

    /**
     * What is left of a wall with a door in the place of {@code stretches}. The pieces of one that bends end right
     * where the door does, which may be a little beside the wall: between the two one could see through.
     */
    static List<Polyline> leftBeside(Segment door, Polyline wall, List<double[]> stretches) {
        List<Polyline> left = left(wall, stretches);
        if (wall.lines().size() == 1) {
            return left;
        }
        Segment first = wall.lines().getFirst();
        Segment last = wall.lines().getLast();
        // Where a ring starts is a spot in it as any other; where an open wall starts it may meet another
        boolean ring = isRing(wall);
        List<Polyline> beside = new ArrayList<>();
        for (Polyline piece : left) {
            Segment start = piece.lines().getFirst();
            Segment end = piece.lines().getLast();
            double[] from = new double[]{start.x1(), start.y1()};
            double[] to = new double[]{end.x2(), end.y2()};
            if (ring || Math.hypot(from[0] - first.x1(), from[1] - first.y1()) > SAME_POINT) {
                from = atDoor(door, from[0], from[1]);
            }
            if (ring || Math.hypot(to[0] - last.x2(), to[1] - last.y2()) > SAME_POINT) {
                to = atDoor(door, to[0], to[1]);
            }
            Polyline moved = Polyline.of(from[0], from[1], piece.bends(), to[0], to[1]);
            if (moved.length() >= MIN_LENGTH) {
                beside.add(moved);
            }
        }
        return beside;
    }

    /** The door's end nearest to where the wall was cut, or that point when the door ends farther from it. */
    private static double @NonNull [] atDoor(Segment door, double x, double y) {
        double one = Math.hypot(door.x1() - x, door.y1() - y);
        double other = Math.hypot(door.x2() - x, door.y2() - y);
        // Beside the wall and, where a piece too short to stay went, that much along it too
        if (Math.min(one, other) > ALONG_TOLERANCE + MIN_LENGTH) {
            return new double[]{x, y};
        }
        return one <= other ? new double[]{door.x1(), door.y1()} : new double[]{door.x2(), door.y2()};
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
