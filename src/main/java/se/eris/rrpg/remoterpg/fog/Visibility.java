package se.eris.rrpg.remoterpg.fog;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.BitSet;
import java.util.List;

/**
 * Field of vision by angular sweep: cast a ray through every wall endpoint (and a hair to either side of it)
 * and keep the nearest hit. Joining the hit points in angle order gives the polygon the origin can see.
 */
public final class Visibility {

    private static final double EPSILON = 1e-5;
    /** How much of a wall's face (board pixels) must be in view for the wall to count as seen. */
    private static final double MIN_SEEN_LENGTH = 1;

    private Visibility() {
    }

    /**
     * What the origin sees: the visible polygon, and which of the walls it actually looked at.
     *
     * @param polygon flat list x0, y0, x1, y1, ... clipped to the square around the origin with the given radius
     *                (callers also apply the circle)
     * @param seen    indexes into the given walls of those with part of their face in view, within the radius. A
     *                wall that only touches the view at a point, like one running away behind a corner, is not seen.
     */
    public record Sight(double[] polygon, BitSet seen) {
    }

    public static double[] polygon(double ox, double oy, double radius, List<Segment> walls) {
        return sight(ox, oy, radius, walls).polygon();
    }

    public static Sight sight(double ox, double oy, double radius, List<Segment> walls) {
        // The box guarantees every ray hits something. Walls are cut off at it, so a ray also passes where a wall
        // leaves the box: otherwise the nearest hit could switch from the wall to the box between two rays.
        double r = radius * 1.5;
        List<Segment> segments = new ArrayList<>();
        List<Integer> wallIndexes = new ArrayList<>();
        for (int i = 0; i < walls.size(); i++) {
            Segment clipped = clip(walls.get(i), ox - r, oy - r, ox + r, oy + r);
            if (clipped != null) {
                segments.add(clipped);
                wallIndexes.add(i);
            }
        }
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
        int[] hit = new int[n];
        for (int i = 0; i < n; i++) {
            double dx = Math.cos(angles[i]);
            double dy = Math.sin(angles[i]);
            double nearest = Double.POSITIVE_INFINITY;
            for (int s = 0; s < segments.size(); s++) {
                double t = rayHit(ox, oy, dx, dy, segments.get(s));
                if (t < nearest) {
                    nearest = t;
                    hit[i] = s;
                }
            }
            polygon[2 * i] = ox + dx * nearest;
            polygon[2 * i + 1] = oy + dy * nearest;
        }

        // No wall endpoint lies strictly between two neighbouring rays, so the nearest wall stays the same across
        // the gap: when both rays hit the same wall, the stretch of its face between the two hits is in view.
        BitSet seen = new BitSet();
        for (int i = 0; i < n; i++) {
            int j = (i + 1) % n;
            if (hit[i] != hit[j] || hit[i] >= wallIndexes.size()) {
                continue;
            }
            Segment face = new Segment(polygon[2 * i], polygon[2 * i + 1], polygon[2 * j], polygon[2 * j + 1]);
            if (Math.hypot(face.x2() - face.x1(), face.y2() - face.y1()) >= MIN_SEEN_LENGTH
                    && distanceToSegment(ox, oy, face) <= radius) {
                seen.set(wallIndexes.get(hit[i]));
            }
        }
        return new Sight(polygon, seen);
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

    /** The part of the segment inside the box (Liang-Barsky), or null if none of it is. */
    private static Segment clip(Segment s, double minX, double minY, double maxX, double maxY) {
        double dx = s.x2() - s.x1();
        double dy = s.y2() - s.y1();
        double[] p = {-dx, dx, -dy, dy};
        double[] q = {s.x1() - minX, maxX - s.x1(), s.y1() - minY, maxY - s.y1()};
        double from = 0;
        double to = 1;
        for (int i = 0; i < 4; i++) {
            if (p[i] == 0) {
                if (q[i] < 0) {
                    return null;
                }
            } else {
                double t = q[i] / p[i];
                if (p[i] < 0) {
                    from = Math.max(from, t);
                } else {
                    to = Math.min(to, t);
                }
            }
        }
        if (from > to) {
            return null;
        }
        return new Segment(s.x1() + dx * from, s.y1() + dy * from, s.x1() + dx * to, s.y1() + dy * to);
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
