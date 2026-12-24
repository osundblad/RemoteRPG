package se.eris.rrpg.remoterpg.fog;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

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
     * thinner than its depth can be seen through. A radius of 0 or less sees nothing: an empty polygon.
     */
    public static @NonNull Sight sight(double ox, double oy, double radius, List<Segment> walls,
                                       List<Darkness> darkness) {
        return sight(ox, oy, radius, walls, darkness, false);
    }

    /**
     * {@link #sight(double, double, double, List, List)}, with {@code everyRay} the polygon as the rays gave it: a
     * corner where each ended, those along a wall too, which {@link #corners} otherwise leaves out. The tests compare
     * the two.
     */
    static @NonNull Sight sight(double ox, double oy, double radius, List<Segment> walls, List<Darkness> darkness,
                                boolean everyRay) {
        if (radius <= 0) {
            // The box would shrink to a point, and the rays would end at infinity.
            return new Sight(new double[0], List.of());
        }
        // The box guarantees every ray hits something. Walls are cut off at it, so a ray also passes where a wall
        // leaves the box: otherwise the nearest hit could switch from the wall to the box between two rays.
        double r = radius * 1.5;
        Box box = new Box(ox - r, oy - r, ox + r, oy + r);
        List<Segment> segments = new ArrayList<>();
        List<Integer> wallIndexes = new ArrayList<>();
        clipToBox(walls, box, segments, wallIndexes);

        List<Darkness> near = new ArrayList<>();
        List<Boolean> inside = new ArrayList<>();
        for (Darkness area : darkness) {
            if (Box.of(area.outline()).overlaps(box)) {
                near.add(area);
                inside.add(Polygon.contains(area.outline(), ox, oy));
            }
        }

        Angles angles = rayAngles(segments, near, inside, ox, oy);
        int n = angles.count();

        Rays rays = new Rays(ox, oy, angles.values(), n);
        double[] ends = angles.ends();
        for (int s = 0; s < segments.size(); s++) {
            rays.stopAt(segments.get(s), s, ends[2 * s], ends[2 * s + 1]);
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

        List<Glimpse> glimpses = glimpses(walls, wallIndexes, polygon, hit, n, ox, oy, radius);
        return new Sight(everyRay ? polygon : corners(polygon, hit, n), glimpses);
    }

    /**
     * The polygon without the points that are no corners of it: where a ray ended on the same wall (or side of the
     * box) as the rays before and after it, between their ends on that wall's line. Rays are cast by every end of
     * every wall around, six a wall, and most end on a wall far in front of the one they were cast by: among some
     * hundred walls nine corners of ten are such points. The shape is the same without them, and everything that
     * walks its outline (the fog's cells, what is in view, the browsers that draw it) has that much less to walk.
     * Where the view ends inside a darkness it is a curve, followed ray by ray: those points all stay.
     */
    private static double[] corners(double[] polygon, int[] hit, int n) {
        double[] corners = new double[2 * n];
        int kept = 0;
        for (int i = 0; i < n; i++) {
            int at = hit[i];
            if (at != IN_DARKNESS && at == hit[(i + n - 1) % n] && at == hit[(i + 1) % n]) {
                continue;
            }
            corners[kept++] = polygon[2 * i];
            corners[kept++] = polygon[2 * i + 1];
        }
        return kept == corners.length ? polygon : Arrays.copyOf(corners, kept);
    }

    /**
     * The walls that reach into the box around the origin, cut off at it, and the box's own four sides after them;
     * with the index in {@code walls} of each wall kept.
     */
    private static void clipToBox(List<Segment> walls, Box box, List<Segment> segments, List<Integer> wallIndexes) {
        for (int i = 0; i < walls.size(); i++) {
            Segment wall = walls.get(i);
            // Most walls lie beyond one of the box's sides: cheaper to tell than to clip them.
            if (box.misses(wall)) {
                continue;
            }
            Segment clipped = clip(wall, box);
            if (clipped != null) {
                segments.add(clipped);
                wallIndexes.add(i);
            }
        }
        segments.add(new Segment(box.minX(), box.minY(), box.maxX(), box.minY()));
        segments.add(new Segment(box.maxX(), box.minY(), box.maxX(), box.maxY()));
        segments.add(new Segment(box.maxX(), box.maxY(), box.minX(), box.maxY()));
        segments.add(new Segment(box.minX(), box.maxY(), box.minX(), box.minY()));
    }

    /**
     * The angles to cast rays at, the first {@code count} of {@code values}, sorted; and the angles of the segments'
     * ends, {@code ends}: each segment's first end, then its second.
     */
    private record Angles(double[] values, int count, double[] ends) {
    }

    /**
     * The angles to cast rays at: at both ends of every segment and just beside them, and at the corners of the
     * darknesses near, sorted.
     */
    private static @NonNull Angles rayAngles(List<Segment> segments, List<Darkness> near, List<Boolean> inside,
                                             double ox, double oy) {
        double[] ends = new double[segments.size() * 2];
        int end = 0;
        for (Segment s : segments) {
            ends[end++] = Math.atan2(s.y1() - oy, s.x1() - ox);
            ends[end++] = Math.atan2(s.y2() - oy, s.x2() - ox);
        }
        double[] sorted = ends.clone();
        Arrays.sort(sorted);
        double[] angles = withNeighbors(sorted);
        int n = angles.length;
        if (near.isEmpty()) {
            return new Angles(angles, n, ends);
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
        return new Angles(angles, n, ends);
    }

    /**
     * Each of the angles, which are sorted, with the angle a hair before it and the one a hair after it, all sorted:
     * what sorting the three of every angle together gives, to the bit, but in one pass over them, since the angles a
     * hair before come in order as the angles themselves do, and so do those a hair after. Three rays are cast for
     * every end of every wall around, and sorting them all was a good part of working out a field of vision.
     */
    static double[] withNeighbors(double[] sorted) {
        int count = sorted.length;
        double[] all = new double[3 * count];
        int before = 0;
        int at = 0;
        int after = 0;
        for (int n = 0; n < all.length; n++) {
            // The least of the three next ones, by the order sorting uses; the earlier kind of two that are equal.
            int kind = -1;
            double least = 0;
            if (before < count) {
                least = sorted[before] - EPSILON;
                kind = 0;
            }
            if (at < count && (kind < 0 || Double.compare(sorted[at], least) < 0)) {
                least = sorted[at];
                kind = 1;
            }
            if (after < count && (kind < 0 || Double.compare(sorted[after] + EPSILON, least) < 0)) {
                least = sorted[after] + EPSILON;
                kind = 2;
            }
            all[n] = least;
            if (kind == 0) {
                before++;
            } else if (kind == 1) {
                at++;
            } else {
                after++;
            }
        }
        return all;
    }

    /**
     * The stretches of walls in view between neighboring rays. No wall endpoint lies strictly between two neighboring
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
            // Most neighbors are a hair apart, three rays to an end of a wall: nothing of a wall is seen between them.
            if (shorterThan(polygon[2 * i], polygon[2 * i + 1], polygon[2 * j], polygon[2 * j + 1], MIN_SEEN_LENGTH)) {
                continue;
            }
            Segment face = insideCircle(Polygon.edge(polygon, i), ox, oy, radius);
            if (face == null || shorterThan(face.x1(), face.y1(), face.x2(), face.y2(), MIN_SEEN_LENGTH)) {
                continue;
            }
            int index = wallIndexes.get(hit[i]);
            Segment wall = walls.get(index);
            double a = wall.along(face.x1(), face.y1());
            double b = wall.along(face.x2(), face.y2());
            glimpses.add(new Glimpse(index, Math.min(a, b), Math.max(a, b)));
        }
        return glimpses;
    }

    /** Whether the points are less than {@code length} apart: told by the squares, without the root. */
    private static boolean shorterThan(double x1, double y1, double x2, double y2, double length) {
        double dx = x2 - x1;
        double dy = y2 - y1;
        return dx * dx + dy * dy < length * length;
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

        /**
         * Ends the rays that run into the segment there, when nothing nearer has ended them. {@code a1} and
         * {@code a2} are the angles of its ends from the origin, as the rays' angles were made of them.
         */
        void stopAt(Segment s, int index, double a1, double a2) {
            if (s.distanceTo(ox, oy) < CLOSE) {
                stop(s, index, 0, count);
                return;
            }
            // Seen from outside it a segment spans less than half a turn, between its ends: no other ray can meet it.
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
                if (count == 0 || to + shift < angles[0] || from + shift > angles[count - 1]) {
                    continue; // no ray is there: most segments have theirs in one turn of the three
                }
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
        double center = 0;
        if (originInside) {
            from = -Math.PI;
            to = Math.PI;
        } else {
            double[] mean = Polygon.center(outline);
            // A convex area seen from outside spans less than half a turn: measure the corners from its center.
            center = Math.atan2(mean[1] - oy, mean[0] - ox);
            from = 0;
            to = 0;
            for (int corner = 0; corner < corners; corner++) {
                double a = normalize(Math.atan2(outline[2 * corner + 1] - oy, outline[2 * corner] - ox) - center);
                from = Math.min(from, a);
                to = Math.max(to, a);
            }
        }
        int steps = (int) Math.ceil((to - from) / DARKNESS_STEP);
        double[] angles = new double[steps + 1 + 3 * corners];
        int n = 0;
        for (int i = 0; i <= steps; i++) {
            angles[n++] = normalize(center + from + (to - from) * i / steps);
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
            double t = rayHit(ox, oy, dx, dy, Polygon.edge(outline, corner));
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

    /** The part of the segment within the circle, or null if none of it is. */
    private static @Nullable Segment insideCircle(Segment s, double cx, double cy, double radius) {
        double[] stretch = s.insideCircle(cx, cy, radius);
        if (stretch == null) {
            return null;
        }
        return s.between(stretch[0], stretch[1]);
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

    /** The part of the segment inside the box, or null if none of it is. */
    private static @Nullable Segment clip(Segment s, Box box) {
        double[] inside = s.insideBox(box.minX(), box.minY(), box.maxX(), box.maxY());
        return inside == null ? null : s.between(inside[0], inside[1]);
    }
}
