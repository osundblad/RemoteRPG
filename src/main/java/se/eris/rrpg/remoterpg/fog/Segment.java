package se.eris.rrpg.remoterpg.fog;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

/** A line segment: a wall that blocks vision, or a stretch of a line. */
public record Segment(double x1, double y1, double x2, double y2) {

    /** The point {@code t} of the way along it. */
    public double @NonNull [] pointAt(double t) {
        return new double[]{x1 + (x2 - x1) * t, y1 + (y2 - y1) * t};
    }

    /** The piece of it from {@code from} to {@code to} of the way along it (0 at its first end, 1 at its second). */
    public @NonNull Segment between(double from, double to) {
        double dx = x2 - x1;
        double dy = y2 - y1;
        return new Segment(x1 + dx * from, y1 + dy * from, x1 + dx * to, y1 + dy * to);
    }

    /** How long it is. */
    public double length() {
        return Math.hypot(x2 - x1, y2 - y1);
    }

    /**
     * Where the nearest point of its line to the given point lies along it: 0 at its first end, 1 at its second, and
     * beyond them past its ends; 0 for a segment of no length.
     */
    public double projection(double x, double y) {
        double dx = x2 - x1;
        double dy = y2 - y1;
        double lengthSquared = dx * dx + dy * dy;
        return lengthSquared == 0 ? 0 : ((x - x1) * dx + (y - y1) * dy) / lengthSquared;
    }

    /**
     * Where the nearest point of it to the given point lies along it: 0 at its first end, 1 at its second; 0 for a
     * segment of no length.
     */
    public double along(double x, double y) {
        return Math.clamp(projection(x, y), 0.0, 1.0);
    }

    /**
     * Which side of its line the point is on, by the sign: positive to its right as it runs from its first end to its
     * second on a board whose y runs down (where {@link #normal} points for a positive scale), negative to its left, 0
     * on the line. Its size is its length times the point's distance from the line.
     */
    public double side(double x, double y) {
        return (x2 - x1) * (y - y1) - (y2 - y1) * (x - x1);
    }

    /**
     * Whether it stands between the two points: the line from the first to the second crosses it or ends on it, or goes
     * by an end of it. One that the first point itself is on stands beside it, not between.
     */
    public boolean standsBetween(double fromX, double fromY, double toX, double toY) {
        double fromSide = side(fromX, fromY);
        double toSide = side(toX, toY);
        if (fromSide == 0 || toSide != 0 && (fromSide > 0) == (toSide > 0)) {
            return false;
        }
        Segment line = new Segment(fromX, fromY, toX, toY);
        double start = line.side(x1, y1);
        double end = line.side(x2, y2);
        return !(start > 0 && end > 0 || start < 0 && end < 0);
    }

    /** How far the point is from the nearest point of it. */
    public double distanceTo(double x, double y) {
        return Math.sqrt(distanceSquaredTo(x, y));
    }

    /** The square of {@link #distanceTo}: to compare with a distance squared, without the root. */
    public double distanceSquaredTo(double x, double y) {
        double dx = x2 - x1;
        double dy = y2 - y1;
        double t = along(x, y);
        double px = x1 + dx * t - x;
        double py = y1 + dy * t - y;
        return px * px + py * py;
    }

    /**
     * A vector {@code scale} long at right angles to it, {x, y}: to its right as it runs from its first end to its
     * second on a board whose y runs down (to its left for a negative scale); {0, 0} for a segment of no length.
     */
    public double @NonNull [] normal(double scale) {
        double dx = x2 - x1;
        double dy = y2 - y1;
        double length = Math.hypot(dx, dy);
        return length == 0 ? new double[]{0, 0} : new double[]{-dy / length * scale, dx / length * scale};
    }

    /**
     * The stretch of it within the circle, as fractions along it: {@code [from, to]} with 0 at its start and 1 at its
     * end; null if none of it is.
     */
    public double @Nullable [] insideCircle(double cx, double cy, double radius) {
        double dx = x2 - x1;
        double dy = y2 - y1;
        double fx = x1 - cx;
        double fy = y1 - cy;
        double a = dx * dx + dy * dy;
        double b = 2 * (fx * dx + fy * dy);
        double c = fx * fx + fy * fy - radius * radius;
        if (a == 0) {
            return c <= 0 ? new double[]{0, 1} : null;
        }
        double discriminant = b * b - 4 * a * c;
        if (discriminant < 0) {
            return null;
        }
        double root = Math.sqrt(discriminant);
        double from = Math.max(0, (-b - root) / (2 * a));
        double to = Math.min(1, (-b + root) / (2 * a));
        return from > to ? null : new double[]{from, to};
    }

    /**
     * The stretch of it within the box whose sides run along the axes (Liang-Barsky), as fractions along it:
     * {@code [from, to]} as {@link #insideCircle} gives them; null if none of it is.
     */
    public double @Nullable [] insideBox(double minX, double minY, double maxX, double maxY) {
        double dx = x2 - x1;
        double dy = y2 - y1;
        // Each side keeps the points where p * t <= q: left, right, top and bottom
        double[] p = {-dx, dx, -dy, dy};
        double[] q = {x1 - minX, maxX - x1, y1 - minY, maxY - y1};
        double from = 0;
        double to = 1;
        for (int i = 0; i < 4; i++) {
            if (p[i] == 0) {
                if (q[i] < 0) {
                    return null;
                }
            } else if (p[i] < 0) {
                from = Math.max(from, q[i] / p[i]);
            } else {
                to = Math.min(to, q[i] / p[i]);
            }
        }
        return from > to ? null : new double[]{from, to};
    }
}
