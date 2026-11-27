package se.eris.rrpg.remoterpg.fog;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * Field of vision by angular sweep: cast a ray through every wall endpoint (and a hair to either side of it)
 * and keep the nearest hit. Joining the hit points in angle order gives the polygon the origin can see. Rays that
 * run into {@link Darkness} end a fixed distance inside it.
 */
public final class Visibility {

    private static final double EPSILON = 1e-5;
    /** How much of a wall's face (board pixels) must be in view for the wall to count as seen. */
    private static final double MIN_SEEN_LENGTH = 1;
    /**
     * Angle between the extra rays cast across darkness: where the view ends inside darkness is a curve, not a
     * straight wall, so it is followed ray by ray.
     */
    private static final double DARKNESS_STEP = Math.toRadians(0.5);
    /**
     * How far outside the directions of a wall's ends rays are still tried against it, so that rounding never loses a hit;
     * far more than it takes.
     */
    private static final double BESIDE_WALL = 1e-4;
    /** A wall nearer the origin than this many board pixels is tried against all rays. */
    private static final double CLOSE = 1;
    /** Marks a ray that ended inside darkness rather than at a wall. */
    private static final int IN_DARKNESS = -1;

    private Visibility() {
    }

    /**
     * What the origin sees: the visible polygon, and which parts of the walls it actually looked at.
     *
     * @param polygon  flat list x0, y0, x1, y1, ... clipped to the square around the origin with the given radius
     *                 (callers also apply the circle)
     * @param glimpses the stretches of wall face in view, within the radius. A wall that only touches the view at a
     *                 point, like one running away behind a corner, is not seen at all.
     */
    public record Sight(double[] polygon, List<Glimpse> glimpses) {
    }

    /**
     * Part of a wall in view: {@code wall} indexes into the given walls, {@code from} and {@code to} run along it
     * from 0 at its first end to 1 at its second, with {@code from <= to}.
     */
    public record Glimpse(int wall, double from, double to) {
    }

    /**
     * An area the view only reaches a little way into: a line of sight may cross at most {@code depth} board pixels of
     * it. {@code outline} is a convex polygon, x0, y0, x1, y1, ...
     */
    public record Darkness(double[] outline, double depth) {
    }

    public static double[] polygon(double ox, double oy, double radius, List<Segment> walls) {
        return sight(ox, oy, radius, walls).polygon();
    }

    public static Sight sight(double ox, double oy, double radius, List<Segment> walls) {
        return sight(ox, oy, radius, walls, List.of());
    }

    /**
     * What the origin sees among walls and darkness. A line of sight ends at the first wall, or once it has run
     * {@link Darkness#depth()} into a darkness, which holds for an origin inside the darkness as well. A darkness
     * thinner than its depth can be seen through.
     */
    public static Sight sight(double ox, double oy, double radius, List<Segment> walls, List<Darkness> darkness) {
        // The box guarantees every ray hits something. Walls are cut off at it, so a ray also passes where a wall
        // leaves the box: otherwise the nearest hit could switch from the wall to the box between two rays.
        double r = radius * 1.5;
        List<Segment> segments = new ArrayList<>();
        List<Integer> wallIndexes = new ArrayList<>();
        clipToBox(walls, ox, oy, r, segments, wallIndexes);

        List<Darkness> near = new ArrayList<>();
        List<Boolean> inside = new ArrayList<>();
        for (Darkness area : darkness) {
            if (overlapsBox(area.outline(), ox - r, oy - r, ox + r, oy + r)) {
                near.add(area);
                inside.add(contains(area.outline(), ox, oy));
            }
        }

        Angles angles = rayAngles(segments, near, inside, ox, oy);
        int n = angles.count();

        Rays rays = new Rays(ox, oy, angles.values(), n);
        for (int s = 0; s < segments.size(); s++) {
            rays.stopAt(segments.get(s), s);
        }
        double[] polygon = new double[n * 2];
        int[] hit = rays.hit;
        for (int i = 0; i < n; i++) {
            double dx = rays.dx[i];
            double dy = rays.dy[i];
            double nearest = rays.nearest[i];
            for (int d = 0; d < near.size(); d++) {
                double t = darknessStop(ox, oy, dx, dy, near.get(d), inside.get(d));
                if (t < nearest) {
                    nearest = t;
                    hit[i] = IN_DARKNESS;
                }
            }
            polygon[2 * i] = ox + dx * nearest;
            polygon[2 * i + 1] = oy + dy * nearest;
        }

        return new Sight(polygon, glimpses(walls, wallIndexes, polygon, hit, n, ox, oy, radius));
    }

    /**
     * The walls that reach into the box of half side {@code r} around the origin, cut off at it, and the box's own four
     * sides after them; with the index in {@code walls} of each wall kept.
     */
    private static void clipToBox(List<Segment> walls, double ox, double oy, double r, List<Segment> segments,
                                  List<Integer> wallIndexes) {
        for (int i = 0; i < walls.size(); i++) {
            Segment wall = walls.get(i);
            if (outsideBox(wall, ox - r, oy - r, ox + r, oy + r)) {
                continue;
            }
            Segment clipped = clip(wall, ox - r, oy - r, ox + r, oy + r);
            if (clipped != null) {
                segments.add(clipped);
                wallIndexes.add(i);
            }
        }
        segments.add(new Segment(ox - r, oy - r, ox + r, oy - r));
        segments.add(new Segment(ox + r, oy - r, ox + r, oy + r));
        segments.add(new Segment(ox + r, oy + r, ox - r, oy + r));
        segments.add(new Segment(ox - r, oy + r, ox - r, oy - r));
    }

    /** The first {@code count} of {@code values} are the angles of the rays, in order. */
    private record Angles(double[] values, int count) {
    }

    /**
     * The angles to cast rays at: at both ends of every segment and just beside them, and at the corners of the
     * darknesses near, sorted.
     */
    private static Angles rayAngles(List<Segment> segments, List<Darkness> near, List<Boolean> inside, double ox,
                                    double oy) {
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
        for (int d = 0; d < near.size(); d++) {
            double[] extra = darknessAngles(near.get(d).outline(), inside.get(d), ox, oy);
            if (n + extra.length > angles.length) {
                angles = Arrays.copyOf(angles, Math.max(2 * angles.length, n + extra.length));
            }
            System.arraycopy(extra, 0, angles, n, extra.length);
            n += extra.length;
        }
        Arrays.sort(angles, 0, n);
        return new Angles(angles, n);
    }

    /**
     * The stretches of walls in view between neighbouring rays. No wall endpoint lies strictly between two neighbouring
     * rays, so the nearest wall stays the same across the gap: when both rays hit the same wall, the stretch of its face
     * between the two hits is in view.
     */
    private static List<Glimpse> glimpses(List<Segment> walls, List<Integer> wallIndexes, double[] polygon, int[] hit,
                                          int n, double ox, double oy, double radius) {
        List<Glimpse> glimpses = new ArrayList<>();
        for (int i = 0; i < n; i++) {
            int j = (i + 1) % n;
            if (hit[i] != hit[j] || hit[i] == IN_DARKNESS || hit[i] >= wallIndexes.size()) {
                continue;
            }
            Segment face = insideCircle(
                    new Segment(polygon[2 * i], polygon[2 * i + 1], polygon[2 * j], polygon[2 * j + 1]), ox, oy, radius);
            if (face == null || Math.hypot(face.x2() - face.x1(), face.y2() - face.y1()) < MIN_SEEN_LENGTH) {
                continue;
            }
            int index = wallIndexes.get(hit[i]);
            Segment wall = walls.get(index);
            double a = along(wall, face.x1(), face.y1());
            double b = along(wall, face.x2(), face.y2());
            glimpses.add(new Glimpse(index, Math.min(a, b), Math.max(a, b)));
        }
        return glimpses;
    }

    /** The rays from the origin in the order of their angles, and the nearest segment each has run into. */
    private static final class Rays {

        private final double ox;
        private final double oy;
        private final double[] angles;
        private final int count;
        private final double[] dx;
        private final double[] dy;
        private final double[] nearest;
        private final int[] hit;

        /** The first {@code count} of the angles are the rays', sorted. */
        Rays(double ox, double oy, double[] angles, int count) {
            this.ox = ox;
            this.oy = oy;
            this.angles = angles;
            this.count = count;
            dx = new double[count];
            dy = new double[count];
            nearest = new double[count];
            hit = new int[count];
            for (int i = 0; i < count; i++) {
                dx[i] = Math.cos(angles[i]);
                dy[i] = Math.sin(angles[i]);
                nearest[i] = Double.POSITIVE_INFINITY;
            }
        }

        /** Ends the rays that run into the segment there, when nothing nearer has ended them. */
        void stopAt(Segment s, int index) {
            if (s.distanceTo(ox, oy) < CLOSE) {
                stop(s, index, 0, count);
                return;
            }
            // Seen from outside it a segment spans less than half a turn, between its ends: no other ray can meet it.
            double a1 = Math.atan2(s.y1() - oy, s.x1() - ox);
            double a2 = Math.atan2(s.y2() - oy, s.x2() - ox);
            double from = Math.min(a1, a2);
            double to = Math.max(a1, a2);
            if (to - from > Math.PI) {
                double start = to;
                to = from + 2 * Math.PI;
                from = start;
            }
            from -= BESIDE_WALL;
            to += BESIDE_WALL;
            // The rays' angles go a little beyond half a turn either way, and the segment's as far as it spans.
            for (int turn = -1; turn <= 1; turn++) {
                double shift = turn * 2 * Math.PI;
                stop(s, index, firstFrom(from + shift), firstFrom(to + shift));
            }
        }

        private void stop(Segment s, int index, int from, int to) {
            for (int i = from; i < to; i++) {
                double t = rayHit(ox, oy, dx[i], dy[i], s);
                if (t < nearest[i]) {
                    nearest[i] = t;
                    hit[i] = index;
                }
            }
        }

        /** The first ray at the angle or beyond it. */
        private int firstFrom(double angle) {
            int low = 0;
            int high = count;
            while (low < high) {
                int middle = (low + high) >>> 1;
                if (angles[middle] < angle) {
                    low = middle + 1;
                } else {
                    high = middle;
                }
            }
            return low;
        }
    }

    /**
     * The directions of the rays cast across a darkness, normalized to -pi..pi: through each corner (and a hair to
     * either side) and evenly spaced between, all the way round when the origin is inside it.
     */
    private static double[] darknessAngles(double[] outline, boolean originInside, double ox, double oy) {
        int corners = outline.length / 2;
        double from;
        double to;
        double centre = 0;
        if (originInside) {
            from = -Math.PI;
            to = Math.PI;
        } else {
            double cx = 0;
            double cy = 0;
            for (int corner = 0; corner < corners; corner++) {
                cx += outline[2 * corner] / corners;
                cy += outline[2 * corner + 1] / corners;
            }
            // A convex area seen from outside spans less than half a turn: measure the corners from its centre.
            centre = Math.atan2(cy - oy, cx - ox);
            from = 0;
            to = 0;
            for (int corner = 0; corner < corners; corner++) {
                double a = normalize(Math.atan2(outline[2 * corner + 1] - oy, outline[2 * corner] - ox) - centre);
                from = Math.min(from, a);
                to = Math.max(to, a);
            }
        }
        int steps = (int) Math.ceil((to - from) / DARKNESS_STEP);
        double[] angles = new double[steps + 1 + 3 * corners];
        int n = 0;
        for (int i = 0; i <= steps; i++) {
            angles[n++] = normalize(centre + from + (to - from) * i / steps);
        }
        for (int corner = 0; corner < corners; corner++) {
            double a = Math.atan2(outline[2 * corner + 1] - oy, outline[2 * corner] - ox);
            angles[n++] = normalize(a - EPSILON);
            angles[n++] = a;
            angles[n++] = normalize(a + EPSILON);
        }
        return angles;
    }

    /** The angle as -pi (inclusive) to pi (exclusive). */
    private static double normalize(double angle) {
        double a = (angle + Math.PI) % (2 * Math.PI);
        return (a < 0 ? a + 2 * Math.PI : a) - Math.PI;
    }

    /**
     * How far along the ray (unit direction) the view ends in the darkness, or infinity when the ray misses it or
     * crosses less than its depth of it. The area is convex, so the ray is in it over a single stretch.
     */
    private static double darknessStop(double ox, double oy, double dx, double dy, Darkness area,
                                       boolean originInside) {
        double[] outline = area.outline();
        int corners = outline.length / 2;
        double enter = Double.POSITIVE_INFINITY;
        double leave = 0;
        for (int corner = 0; corner < corners; corner++) {
            int next = (corner + 1) % corners;
            double t = rayHit(ox, oy, dx, dy, new Segment(outline[2 * corner], outline[2 * corner + 1],
                    outline[2 * next], outline[2 * next + 1]));
            if (t != Double.POSITIVE_INFINITY) {
                enter = Math.min(enter, t);
                leave = Math.max(leave, t);
            }
        }
        if (originInside) {
            enter = 0;
            if (leave == 0) {
                leave = Double.POSITIVE_INFINITY; // only for rounding trouble: no way out found
            }
        } else if (enter == Double.POSITIVE_INFINITY) {
            return Double.POSITIVE_INFINITY;
        }
        return leave - enter > area.depth() ? enter + area.depth() : Double.POSITIVE_INFINITY;
    }

    /** Whether any part of the polygon's bounding box lies in the box. */
    private static boolean overlapsBox(double[] outline, double minX, double minY, double maxX, double maxY) {
        double left = Double.POSITIVE_INFINITY;
        double top = Double.POSITIVE_INFINITY;
        double right = Double.NEGATIVE_INFINITY;
        double bottom = Double.NEGATIVE_INFINITY;
        for (int i = 0; i + 1 < outline.length; i += 2) {
            left = Math.min(left, outline[i]);
            right = Math.max(right, outline[i]);
            top = Math.min(top, outline[i + 1]);
            bottom = Math.max(bottom, outline[i + 1]);
        }
        return left <= maxX && right >= minX && top <= maxY && bottom >= minY;
    }

    /** Where a point on the wall lies along it: 0 at its first end, 1 at its second. */
    private static double along(Segment wall, double x, double y) {
        double dx = wall.x2() - wall.x1();
        double dy = wall.y2() - wall.y1();
        double lengthSquared = dx * dx + dy * dy;
        return lengthSquared == 0 ? 0
                : Math.max(0, Math.min(1, ((x - wall.x1()) * dx + (y - wall.y1()) * dy) / lengthSquared));
    }

    /** The part of the segment within the circle, or null if none of it is. */
    private static Segment insideCircle(Segment s, double cx, double cy, double radius) {
        double[] stretch = s.insideCircle(cx, cy, radius);
        if (stretch == null) {
            return null;
        }
        double[] start = s.pointAt(stretch[0]);
        double[] end = s.pointAt(stretch[1]);
        return new Segment(start[0], start[1], end[0], end[1]);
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

    /** Whether the segment lies beyond one of the box's sides, as most do: cheaper to tell than to {@link #clip} it. */
    private static boolean outsideBox(Segment s, double minX, double minY, double maxX, double maxY) {
        return s.x1() < minX && s.x2() < minX || s.x1() > maxX && s.x2() > maxX
                || s.y1() < minY && s.y2() < minY || s.y1() > maxY && s.y2() > maxY;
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
}
