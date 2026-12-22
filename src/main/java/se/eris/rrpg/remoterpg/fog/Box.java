package se.eris.rrpg.remoterpg.fog;

import org.jspecify.annotations.NonNull;

import java.util.List;

/**
 * A box whose sides run along the axes, such as the one around some points or segments. The box around nothing runs
 * from infinity to minus infinity, so it overlaps nothing.
 */
public record Box(double minX, double minY, double maxX, double maxY) {

    /** The box around the corners of a polygon, or the points of a line, given as a flat list x0, y0, x1, y1, ... */
    public static @NonNull Box of(double[] points) {
        return of(points, 0, points.length);
    }

    /** The box around the points from index {@code from} to index {@code to} (exclusive) of a flat list of points. */
    public static @NonNull Box of(double[] points, int from, int to) {
        double minX = Double.POSITIVE_INFINITY;
        double minY = Double.POSITIVE_INFINITY;
        double maxX = Double.NEGATIVE_INFINITY;
        double maxY = Double.NEGATIVE_INFINITY;
        for (int i = from; i + 1 < to; i += 2) {
            minX = Math.min(minX, points[i]);
            maxX = Math.max(maxX, points[i]);
            minY = Math.min(minY, points[i + 1]);
            maxY = Math.max(maxY, points[i + 1]);
        }
        return new Box(minX, minY, maxX, maxY);
    }

    /** The box around the segment. */
    public static @NonNull Box of(Segment s) {
        return new Box(Math.min(s.x1(), s.x2()), Math.min(s.y1(), s.y2()), Math.max(s.x1(), s.x2()),
                Math.max(s.y1(), s.y2()));
    }

    /** The box around the segments. */
    public static @NonNull Box of(List<Segment> segments) {
        double minX = Double.POSITIVE_INFINITY;
        double minY = Double.POSITIVE_INFINITY;
        double maxX = Double.NEGATIVE_INFINITY;
        double maxY = Double.NEGATIVE_INFINITY;
        for (Segment s : segments) {
            minX = Math.min(minX, Math.min(s.x1(), s.x2()));
            minY = Math.min(minY, Math.min(s.y1(), s.y2()));
            maxX = Math.max(maxX, Math.max(s.x1(), s.x2()));
            maxY = Math.max(maxY, Math.max(s.y1(), s.y2()));
        }
        return new Box(minX, minY, maxX, maxY);
    }

    /** The box grown by {@code reach} on every side. */
    public @NonNull Box widened(double reach) {
        return new Box(minX - reach, minY - reach, maxX + reach, maxY + reach);
    }

    /** Whether the boxes overlap or touch. */
    public boolean overlaps(Box other) {
        return minX <= other.maxX && maxX >= other.minX && minY <= other.maxY && maxY >= other.minY;
    }

    /** Whether the other box comes within {@code reach} of this one along both axes, touching counted. */
    public boolean near(Box other, double reach) {
        return other.minX <= maxX + reach && other.maxX >= minX - reach
                && other.minY <= maxY + reach && other.maxY >= minY - reach;
    }

    /**
     * Whether the segment lies wholly beyond one of its sides, as most segments far from a small box do: cheaper to
     * tell than where it crosses the box. A segment that only touches a side is not beyond it.
     */
    public boolean misses(Segment s) {
        return misses(s.x1(), s.y1(), s.x2(), s.y2());
    }

    /** As {@link #misses(Segment)}, for the segment from ({@code x1}, {@code y1}) to ({@code x2}, {@code y2}). */
    public boolean misses(double x1, double y1, double x2, double y2) {
        return x1 < minX && x2 < minX || x1 > maxX && x2 > maxX
                || y1 < minY && y2 < minY || y1 > maxY && y2 > maxY;
    }
}
