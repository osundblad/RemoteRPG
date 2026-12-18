package se.eris.rrpg.remoterpg.fog;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

/** A line segment: a wall that blocks vision, or a stretch of a line. */
public record Segment(double x1, double y1, double x2, double y2) {

    /** The point {@code t} of the way along it. */
    public double @NonNull [] pointAt(double t) {
        return new double[]{x1 + (x2 - x1) * t, y1 + (y2 - y1) * t};
    }

    /**
     * Where the nearest point of it to the given point lies along it: 0 at its first end, 1 at its second; 0 for a
     * segment of no length.
     */
    public double along(double x, double y) {
        double dx = x2 - x1;
        double dy = y2 - y1;
        double lengthSquared = dx * dx + dy * dy;
        return lengthSquared == 0 ? 0 : Math.clamp(((x - x1) * dx + (y - y1) * dy) / lengthSquared, 0.0, 1.0);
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
