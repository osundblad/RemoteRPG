package se.eris.rrpg.remoterpg.fog;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.List;

/**
 * Field of vision by angular sweep: cast a ray through every wall endpoint (and a hair to either side of it)
 * and keep the nearest hit. Joining the hit points in angle order gives the polygon the origin can see.
 */
public final class Visibility {

    private static final double EPSILON = 1e-5;

    private Visibility() {
    }

    /**
     * @return the visible polygon as a flat list x0, y0, x1, y1, ... clipped to the square around the origin
     * with the given radius (callers also apply the circle)
     */
    public static double[] polygon(double ox, double oy, double radius, Collection<Segment> walls) {
        List<Segment> segments = new ArrayList<>();
        for (Segment wall : walls) {
            if (distanceToSegment(ox, oy, wall) <= radius * 1.5) {
                segments.add(wall);
            }
        }
        // The box guarantees every ray hits something.
        double r = radius * 1.5;
        segments.add(new Segment(ox - r, oy - r, ox + r, oy - r));
        segments.add(new Segment(ox + r, oy - r, ox + r, oy + r));
        segments.add(new Segment(ox + r, oy + r, ox - r, oy + r));
        segments.add(new Segment(ox - r, oy + r, ox - r, oy - r));

        double[] angles = new double[segments.size() * 6];
        int n = 0;
        for (Segment s : segments) {
            double a1 = Math.atan2(s.y1() - oy, s.x1() - ox);
            double a2 = Math.atan2(s.y2() - oy, s.x2() - ox);
            angles[n++] = a1 - EPSILON;
            angles[n++] = a1;
            angles[n++] = a1 + EPSILON;
            angles[n++] = a2 - EPSILON;
            angles[n++] = a2;
            angles[n++] = a2 + EPSILON;
        }
        Arrays.sort(angles, 0, n);

        double[] polygon = new double[n * 2];
        int p = 0;
        for (int i = 0; i < n; i++) {
            double dx = Math.cos(angles[i]);
            double dy = Math.sin(angles[i]);
            double nearest = Double.POSITIVE_INFINITY;
            for (Segment s : segments) {
                double t = rayHit(ox, oy, dx, dy, s);
                if (t < nearest) {
                    nearest = t;
                }
            }
            polygon[p++] = ox + dx * nearest;
            polygon[p++] = oy + dy * nearest;
        }
        return Arrays.copyOf(polygon, p);
    }

    /** Even-odd test of a point against a flat polygon. */
    public static boolean contains(double[] polygon, double px, double py) {
        boolean inside = false;
        int count = polygon.length / 2;
        for (int i = 0, j = count - 1; i < count; j = i++) {
            double xi = polygon[2 * i];
            double yi = polygon[2 * i + 1];
            double xj = polygon[2 * j];
            double yj = polygon[2 * j + 1];
            if ((yi > py) != (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) {
                inside = !inside;
            }
        }
        return inside;
    }

    /** Distance along the ray (unit direction) to the segment, or infinity if it misses. */
    private static double rayHit(double ox, double oy, double dx, double dy, Segment s) {
        double sx = s.x2() - s.x1();
        double sy = s.y2() - s.y1();
        double denominator = dx * sy - dy * sx;
        if (Math.abs(denominator) < 1e-12) {
            return Double.POSITIVE_INFINITY; // parallel
        }
        double px = s.x1() - ox;
        double py = s.y1() - oy;
        double t = (px * sy - py * sx) / denominator;
        double u = (px * dy - py * dx) / denominator;
        if (t < 0 || u < -1e-9 || u > 1 + 1e-9) {
            return Double.POSITIVE_INFINITY;
        }
        return t;
    }

    static double distanceToSegment(double px, double py, Segment s) {
        double dx = s.x2() - s.x1();
        double dy = s.y2() - s.y1();
        double lengthSquared = dx * dx + dy * dy;
        double t = lengthSquared == 0 ? 0
                : Math.max(0, Math.min(1, ((px - s.x1()) * dx + (py - s.y1()) * dy) / lengthSquared));
        return Math.hypot(px - (s.x1() + t * dx), py - (s.y1() + t * dy));
    }
}
