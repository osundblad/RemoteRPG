package se.eris.rrpg.remoterpg.domain;

import org.jspecify.annotations.NonNull;

import java.util.ArrayList;
import java.util.List;

import static se.eris.rrpg.remoterpg.domain.BoardGrid.SQUARE;

/**
 * The hexes of a hex map: {@link BoardGrid#SQUARE} board pixels across their flat sides, so a hex is as long as a
 * square, laid out from the board's (0, 0) with the first hex's top and left edges on it. A hex is named by its axial
 * coordinates (q along a row, r down the rows).
 *
 * <p>Everything is worked out for hexes with a corner at the top ({@link GridShape#HEX_POINTY}); those with a flat side
 * at the top ({@link GridShape#HEX_FLAT}) are the same mirrored along the diagonal, so x and y swap on the way in and
 * out.
 */
public final class Hexes {

    /** Across a hex, from flat side to flat side, in board pixels. */
    public static final double WIDTH = SQUARE;
    /** From a hex's middle to a corner. */
    public static final double RADIUS = WIDTH / Math.sqrt(3);
    /** From one row of pointy-top hexes to the next (between columns, for flat-top ones). */
    public static final double ROW = 1.5 * RADIUS;

    /** How much shorter than its circle's radius a hex's middle must be from a token's center to be under it. */
    private static final double FOOTPRINT_SLACK = 0.5;

    private Hexes() {
    }

    /** A hex, by its axial coordinates. */
    public record Hex(int q, int r) {

        /** How many steps from hex to hex it takes to get from this hex to {@code other}. */
        public int steps(Hex other) {
            int dq = q - other.q;
            int dr = r - other.r;
            return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
        }

        /** The six hexes around it. */
        public @NonNull List<Hex> neighbours() {
            return List.of(new Hex(q + 1, r), new Hex(q - 1, r), new Hex(q, r + 1), new Hex(q, r - 1),
                    new Hex(q + 1, r - 1), new Hex(q - 1, r + 1));
        }
    }

    /** The hex the point (x, y) lies in. */
    public static @NonNull Hex at(GridShape shape, double x, double y) {
        boolean flat = shape == GridShape.HEX_FLAT;
        double px = flat ? y : x;
        double py = flat ? x : y;
        double r = (py - RADIUS) / ROW;
        double q = (px - WIDTH / 2) / WIDTH - r / 2;
        return round(q, r);
    }

    /** The middle of a hex. */
    public static @NonNull BoardPoint centre(GridShape shape, Hex hex) {
        return pointy(shape, WIDTH / 2 + WIDTH * (hex.q() + hex.r() / 2.0), RADIUS + ROW * hex.r());
    }

    /**
     * The six corners of a hex. A corner is shared by three hexes; it is put on the corners' lattice (whole halves of a
     * hex's width across, whole halves of its radius down, for pointy-top hexes), so it is the same point whichever of
     * them it comes from, to the last bit.
     */
    public static List<BoardPoint> corners(GridShape shape, Hex hex) {
        return around(shape, hex, new double[][]{{0, -RADIUS}, {WIDTH / 2, -RADIUS / 2}, {WIDTH / 2, RADIUS / 2},
                {0, RADIUS}, {-WIDTH / 2, RADIUS / 2}, {-WIDTH / 2, -RADIUS / 2}}, WIDTH / 2, RADIUS / 2);
    }

    /**
     * The middles of a hex's six sides, halfway to the surrounding hexes; like the corners, put on their lattice (whole
     * quarters of a hex's width and of its radius), so the two hexes of a side give the same point.
     */
    public static List<BoardPoint> sideMiddles(GridShape shape, Hex hex) {
        return around(shape, hex, new double[][]{{WIDTH / 2, 0}, {WIDTH / 4, ROW / 2}, {-WIDTH / 4, ROW / 2},
                {-WIDTH / 2, 0}, {-WIDTH / 4, -ROW / 2}, {WIDTH / 4, -ROW / 2}}, WIDTH / 4, RADIUS / 4);
    }

    /**
     * The corner nearest the point (x, y): one of the corners of the hex it lies in, the first in {@link #corners}'s
     * order when several are as near. Compared by squared distances, which the clients work out to the same bits.
     */
    public static BoardPoint nearestCorner(GridShape shape, double x, double y) {
        BoardPoint nearest = null;
        double best = Double.POSITIVE_INFINITY;
        for (BoardPoint corner : corners(shape, at(shape, x, y))) {
            double squared = squared(corner, x, y);
            if (squared < best) {
                best = squared;
                nearest = corner;
            }
        }
        return nearest;
    }

    /**
     * Where a token of {@code size} (see {@link TokenSize}) put down at (x, y) goes on whole hexes: one an odd number
     * of hexes across (or ½) in the middle of the hex the point lies in, one an even number across on the nearest
     * corner, where three hexes meet.
     */
    public static BoardPoint spot(GridShape shape, double x, double y, double size) {
        if (TokenSize.across(size) % 2 == 0) {
            return nearestCorner(shape, x, y);
        }
        return centre(shape, at(shape, x, y));
    }

    /**
     * The hexes a token of {@code size} at (x, y) takes: those of where it would land on whole hexes ({@link #spot})
     * whose middle lies inside its circle. A token of ½ or 1 takes one hex, 2 takes 3, 3 takes 7 and 4 takes 12.
     */
    public static List<Hex> footprint(GridShape shape, double x, double y, double size) {
        BoardPoint spot = spot(shape, x, y, size);
        int across = TokenSize.across(size);
        if (across == 1) {
            return List.of(at(shape, spot.x(), spot.y()));
        }
        double reach = across * WIDTH / 2 - FOOTPRINT_SLACK;
        List<Hex> hexes = new ArrayList<>();
        for (Hex hex : within(at(shape, spot.x(), spot.y()), across)) {
            if (squared(centre(shape, hex), spot.x(), spot.y()) < reach * reach) {
                hexes.add(hex);
            }
        }
        return hexes;
    }

    /** The squared distance from {@code point} to (x, y). */
    private static double squared(BoardPoint point, double x, double y) {
        double dx = point.x() - x;
        double dy = point.y() - y;
        return dx * dx + dy * dy;
    }

    /** The hexes at most {@code steps} steps from {@code middle}, it included. */
    public static List<Hex> within(Hex middle, int steps) {
        List<Hex> hexes = new ArrayList<>();
        for (int dq = -steps; dq <= steps; dq++) {
            for (int dr = Math.max(-steps, -dq - steps); dr <= Math.min(steps, -dq + steps); dr++) {
                hexes.add(new Hex(middle.q() + dq, middle.r() + dr));
            }
        }
        return hexes;
    }

    /**
     * Points at offsets from a hex's middle, worked out for pointy-top hexes and put on the lattice of {@code across}
     * by {@code down} (mirrored for flat-top ones).
     */
    private static List<BoardPoint> around(GridShape shape, Hex hex, double[][] offsets, double across, double down) {
        double x = WIDTH / 2 + WIDTH * (hex.q() + hex.r() / 2.0);
        double y = RADIUS + ROW * hex.r();
        List<BoardPoint> points = new ArrayList<>(offsets.length);
        for (double[] offset : offsets) {
            points.add(pointy(shape, Math.round((x + offset[0]) / across) * across,
                    Math.round((y + offset[1]) / down) * down));
        }
        return points;
    }

    /** A point worked out for pointy-top hexes, mirrored for flat-top ones. */
    private static @NonNull BoardPoint pointy(GridShape shape, double x, double y) {
        //noinspection SuspiciousNameCombination
        return shape == GridShape.HEX_FLAT ? new BoardPoint(y, x) : new BoardPoint(x, y);
    }

    /** The hex fractional axial coordinates lie in, the one whose middle is nearest (rounded as cube coordinates). */
    private static @NonNull Hex round(double q, double r) {
        double s = -q - r;
        long rq = Math.round(q);
        long rr = Math.round(r);
        long rs = Math.round(s);
        double dq = Math.abs(rq - q);
        double dr = Math.abs(rr - r);
        double ds = Math.abs(rs - s);
        if (dq > dr && dq > ds) {
            rq = -rr - rs;
        } else if (dr > ds) {
            rr = -rq - rs;
        }
        return new Hex((int) rq, (int) rr);
    }
}
