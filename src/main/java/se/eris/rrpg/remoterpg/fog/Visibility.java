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
 * <p>
 * Nothing beyond the radius counts, and the polygon has a corner only where the view itself turns (see
 * {@link #turns}): it is the same polygon whatever lies out of view.
 */
public final class Visibility {

    private static final double EPSILON = 1e-5;
    /** How much of a wall's face (board pixels) must be in view for the wall to count as seen. */
    private static final double MIN_SEEN_LENGTH = 1;
    /**
     * Angle between the extra rays cast across darkness: where the view ends inside darkness is a curve, not a
     * straight wall, so it is followed ray by ray. The rays go in fixed directions, the same from every origin and
     * for every darkness: so many times this angle.
     */
    private static final double DARKNESS_STEP = Math.toRadians(0.5);
    /** How many such directions there are all the way round. */
    private static final int DARKNESS_STEPS = 720;
    /**
     * How far outside the directions of a wall's ends rays are still tried against it, so that rounding never loses a hit;
     * far more than it takes.
     */
    private static final double BESIDE_WALL = 1e-4;
    /** A wall nearer the origin than this many board pixels is tried against all rays. */
    private static final double CLOSE = 1;
    /** How far to the side of a ray (as an angle) a crossing of two walls still counts as on it. */
    private static final double BESIDE_RAY = 1e-9;
    /** How much further round than a crossing of two walls (as an angle) the wall beyond it is looked for. */
    private static final double PAST = 1e-7;
    /**
     * How much nearer than an end of a wall (board pixels) a ray cast at it may have ended for the end to count as
     * in view; and how near each other two corners of a view are one corner.
     */
    private static final double AT = 1e-6;

    private Visibility() {
    }

    /**
     * What the origin sees: the visible polygon, and which parts of the walls it actually looked at.
     *
     * @param polygon  flat list x0, y0, x1, y1, ... of the corners of the view, in the order of their directions. Past
     *                 the radius it goes on to the square around the origin, half as large again, as if nothing stood
     *                 there: callers apply the circle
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
     * corner where each ended, which {@link #turns} otherwise picks from. The tests compare the two.
     */
    static @NonNull Sight sight(double ox, double oy, double radius, List<Segment> walls, List<Darkness> darkness,
                                boolean everyRay) {
        if (radius <= 0) {
            // The box would shrink to a point, and the rays would end at infinity.
            return new Sight(new double[0], List.of());
        }
        // The box guarantees every ray hits something. Walls are cut off at the circle of the radius, so a ray also
        // passes where a wall leaves it: otherwise the nearest hit could switch from the wall to the box between two
        // rays.
        double r = radius * 1.5;
        Box box = new Box(ox - r, oy - r, ox + r, oy + r);
        Box reach = new Box(ox - radius, oy - radius, ox + radius, oy + radius);
        List<Segment> segments = new ArrayList<>();
        List<Integer> wallIndexes = new ArrayList<>();
        clipToCircle(walls, ox, oy, radius, reach, segments, wallIndexes);
        int inReach = segments.size();
        segments.add(new Segment(box.minX(), box.minY(), box.maxX(), box.minY()));
        segments.add(new Segment(box.maxX(), box.minY(), box.maxX(), box.maxY()));
        segments.add(new Segment(box.maxX(), box.maxY(), box.minX(), box.maxY()));
        segments.add(new Segment(box.minX(), box.maxY(), box.minX(), box.minY()));

        List<Darkness> near = new ArrayList<>();
        List<Boolean> inside = new ArrayList<>();
        int sides = 0;
        for (Darkness area : darkness) {
            if (Box.of(area.outline()).overlaps(reach)) {
                near.add(area);
                inside.add(Polygon.contains(area.outline(), ox, oy));
                sides = Math.max(sides, area.outline().length / 2);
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
        int[] entered = new int[1];
        for (int i = 0; i < n; i++) {
            double dx = rays.dx[i];
            double dy = rays.dy[i];
            double nearest = rays.nearest[i];
            for (int d = 0; d < near.size(); d++) {
                double t = darknessStop(ox, oy, dx, dy, near.get(d), inside.get(d), entered);
                if (t < nearest && t < radius) {
                    nearest = t;
                    // Which darkness, and the side of it the ray went in by: the curve the view ends on turns where
                    // either changes.
                    hit[i] = -1 - (d * (sides + 1) + entered[0]);
                }
            }
            rays.nearest[i] = nearest;
            polygon[2 * i] = ox + dx * nearest;
            polygon[2 * i + 1] = oy + dy * nearest;
        }

        List<Glimpse> glimpses = glimpses(walls, wallIndexes, polygon, hit, n, ox, oy, radius);
        return new Sight(everyRay ? polygon : turns(rays, polygon, segments, inReach, ends, near, radius), glimpses);
    }

    /**
     * The corners of the view, of all the points where a ray ended ({@code polygon}): those where the view turns.
     * Rays are cast by every end of every wall and every corner of every darkness around, three each, and most end
     * on something in front of what they were cast by, or short of it: on the outline of the view, but at no corner
     * of it. A corner is
     * <ul>
     * <li>where a ray cast by an end of a wall (or a corner of a darkness) got that far, and the rays a hair to
     * either side of it ended on different things: the end is in view, and the view turns at it;</li>
     * <li>where two walls in view cross, which no ray is cast by;</li>
     * <li>along the curve the view ends on inside a darkness: where a ray in one of the fixed directions
     * ({@link #DARKNESS_STEP}) ended in it, and the next such ray to either side, for where the curve begins and
     * ends.</li>
     * </ul>
     * So the polygon is made of what is in view alone: a wall behind another, beyond the radius or further into a
     * darkness than the view goes changes no corner of it. Among some hundred walls nine of ten points are no
     * corners, and everything that walks the outline (the fog's cells, what is in view, the browsers that draw it)
     * has that much less to walk.
     *
     * @param inReach how many of the segments are walls: the four after them are the sides of the box
     */
    private static double[] turns(Rays rays, double[] polygon, List<Segment> segments, int inReach, double[] ends,
                                  List<Darkness> near, double radius) {
        int n = rays.count;
        boolean[] turn = new boolean[n];
        for (int s = 0; s < segments.size(); s++) {
            Segment segment = segments.get(s);
            // A corner of the box lies beyond the radius, as it is meant to
            double within = s < inReach ? radius : Double.POSITIVE_INFINITY;
            double a1 = ends[2 * s];
            double a2 = ends[2 * s + 1];
            rays.turnAt(turn, a1, a1 - EPSILON, a1 + EPSILON, segment.x1(), segment.y1(), within);
            rays.turnAt(turn, a2, a2 - EPSILON, a2 + EPSILON, segment.x2(), segment.y2(), within);
        }
        for (Darkness area : near) {
            double[] outline = area.outline();
            for (int corner = 0; corner < outline.length / 2; corner++) {
                double x = outline[2 * corner];
                double y = outline[2 * corner + 1];
                double a = Math.atan2(y - rays.oy, x - rays.ox);
                rays.turnAt(turn, a, normalize(a - EPSILON), normalize(a + EPSILON), x, y, radius);
            }
        }
        if (!near.isEmpty()) {
            rays.turnsInDarkness(turn);
        }

        int[] hit = rays.hit;
        Corners corners = new Corners(n);
        for (int i = 0; i < n; i++) {
            if (turn[i]) {
                corners.add(polygon[2 * i], polygon[2 * i + 1]);
            }
            int j = (i + 1) % n;
            // Two rays of the three by one end have that end between them, and nothing more
            if (hit[i] != hit[j] && hit[i] >= 0 && hit[i] < inReach && hit[j] >= 0 && hit[j] < inReach
                    && !(turn[i] && turn[j] && rays.angles[j] - rays.angles[i] <= 2 * EPSILON)) {
                crossings(corners, rays, i, j, segments, inReach);
            }
        }
        return corners.closed();
    }

    /** The corners of a view as they are found, in order: x0, y0, x1, y1, ... */
    private static final class Corners {

        private double[] numbers;
        private int count;

        Corners(int room) {
            numbers = new double[2 * Math.max(4, room)];
        }

        /** Adds the corner, unless it is the one before it. */
        void add(double x, double y) {
            if (count > 0 && same(numbers[count - 2], numbers[count - 1], x, y)) {
                return;
            }
            if (count == numbers.length) {
                numbers = Arrays.copyOf(numbers, 2 * count);
            }
            numbers[count++] = x;
            numbers[count++] = y;
        }

        /** The polygon: the last corner left out when it is the first one again. */
        double[] closed() {
            int end = count > 2 && same(numbers[0], numbers[1], numbers[count - 2], numbers[count - 1])
                    ? count - 2 : count;
            return Arrays.copyOf(numbers, end);
        }
    }

    /** Whether the two points are one corner. */
    private static boolean same(double x1, double y1, double x2, double y2) {
        return Math.abs(x1 - x2) <= AT && Math.abs(y1 - y2) <= AT;
    }

    /**
     * Adds the corners of the view between two neighboring rays that ended on different walls with no end of a wall
     * in view between them: where the nearest wall is crossed by the next, from the wall the first ray ended on to the
     * one the second did.
     */
    private static void crossings(Corners corners, Rays rays, int i, int j, List<Segment> segments, int inReach) {
        int[] hit = rays.hit;
        int current = hit[i];
        double fromX = rays.dx[i];
        double fromY = rays.dy[i];
        double toX = rays.dx[j];
        double toY = rays.dy[j];
        // Each wall is the nearest once at most between two rays: no more crossings than walls
        for (int step = 0; step < inReach && current != hit[j]; step++) {
            Segment wall = segments.get(current);
            double minX = Math.min(wall.x1(), wall.x2());
            double maxX = Math.max(wall.x1(), wall.x2());
            double minY = Math.min(wall.y1(), wall.y2());
            double maxY = Math.max(wall.y1(), wall.y2());
            double[] first = null;
            double firstX = 0;
            double firstY = 0;
            for (int s = 0; s < inReach; s++) {
                Segment other = segments.get(s);
                // Most walls lie wholly to one side of this one's box: cheaper to tell than to work out a crossing
                if (s == current || Math.max(other.x1(), other.x2()) < minX || Math.min(other.x1(), other.x2()) > maxX
                        || Math.max(other.y1(), other.y2()) < minY || Math.min(other.y1(), other.y2()) > maxY) {
                    continue;
                }
                double[] crossing = crossing(wall, other);
                if (crossing == null) {
                    continue;
                }
                double vx = crossing[0] - rays.ox;
                double vy = crossing[1] - rays.oy;
                double beside = BESIDE_RAY * Math.hypot(vx, vy);
                // From where the view is now on, not beyond the second ray, and before any found so far
                if (fromX * vy - fromY * vx < -beside || vx * toY - vy * toX < -beside
                        || (first != null && vx * firstY - vy * firstX <= 0)) {
                    continue;
                }
                first = crossing;
                firstX = vx;
                firstY = vy;
            }
            double length = Math.hypot(firstX, firstY);
            if (first == null || rays.nearest(firstX / length, firstY / length, segments, inReach) < length - AT) {
                break; // none, or one behind another wall: nothing the view turns at
            }
            corners.add(first[0], first[1]);
            // What is nearest a little further round is what the view goes on along
            fromX = firstX / length - firstY / length * PAST;
            fromY = firstY / length + firstX / length * PAST;
            if (fromX * toY - fromY * toX <= 0) {
                break; // the second ray comes first, and it tells
            }
            current = rays.nearestWall(fromX, fromY, segments, inReach);
            if (current < 0) {
                break;
            }
        }
    }

    /**
     * Where the two segments cross, each at least {@link #AT} from its ends; null when they do not, or only touch:
     * a wall that ends on another is in view by its end, as every end is.
     */
    private static double @Nullable [] crossing(Segment a, Segment b) {
        double ax = a.x2() - a.x1();
        double ay = a.y2() - a.y1();
        double bx = b.x2() - b.x1();
        double by = b.y2() - b.y1();
        double denominator = ax * by - ay * bx;
        if (Math.abs(denominator) < 1e-12) {
            return null; // parallel
        }
        double px = b.x1() - a.x1();
        double py = b.y1() - a.y1();
        double t = (px * by - py * bx) / denominator;
        double u = (px * ay - py * ax) / denominator;
        double marginA = AT / Math.hypot(ax, ay);
        double marginB = AT / Math.hypot(bx, by);
        if (t < marginA || t > 1 - marginA || u < marginB || u > 1 - marginB) {
            return null;
        }
        return new double[]{a.x1() + ax * t, a.y1() + ay * t};
    }

    /**
     * The walls that reach into the circle of the radius around the origin, cut off at it; with the index in
     * {@code walls} of each wall kept. {@code reach} is the square around the circle.
     */
    private static void clipToCircle(List<Segment> walls, double ox, double oy, double radius, Box reach,
                                     List<Segment> segments, List<Integer> wallIndexes) {
        for (int i = 0; i < walls.size(); i++) {
            Segment wall = walls.get(i);
            // Most walls lie beyond one of the square's sides: cheaper to tell than to clip them.
            if (reach.misses(wall)) {
                continue;
            }
            double[] inside = wall.insideCircle(ox, oy, radius);
            if (inside != null && inside[0] < inside[1]) {
                segments.add(wall.between(inside[0], inside[1]));
                wallIndexes.add(i);
            }
        }
    }

    /**
     * The angles to cast rays at, the first {@code count} of {@code values}, sorted, each once; and the angles of the
     * segments' ends, {@code ends}: each segment's first end, then its second.
     */
    private record Angles(double[] values, int count, double[] ends) {
    }

    /**
     * The angles to cast rays at: at both ends of every segment and just beside them, at the corners of the
     * darknesses near and just beside them, and across each darkness in the fixed directions; sorted, each once (walls
     * that meet share an end).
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
        if (!near.isEmpty()) {
            boolean[] steps = new boolean[DARKNESS_STEPS];
            int corners = 0;
            for (int d = 0; d < near.size(); d++) {
                corners += near.get(d).outline().length / 2;
                across(near.get(d).outline(), inside.get(d), ox, oy, steps);
            }
            angles = Arrays.copyOf(angles, n + 3 * corners + DARKNESS_STEPS);
            for (Darkness area : near) {
                double[] outline = area.outline();
                for (int corner = 0; corner < outline.length / 2; corner++) {
                    double a = Math.atan2(outline[2 * corner + 1] - oy, outline[2 * corner] - ox);
                    angles[n++] = normalize(a - EPSILON);
                    angles[n++] = a;
                    angles[n++] = normalize(a + EPSILON);
                }
            }
            for (int step = 0; step < DARKNESS_STEPS; step++) {
                if (steps[step]) {
                    angles[n++] = direction(step);
                }
            }
            Arrays.sort(angles, 0, n);
        }
        int count = 0;
        for (int i = 0; i < n; i++) {
            if (count == 0 || angles[i] != angles[count - 1]) {
                angles[count++] = angles[i];
            }
        }
        return new Angles(angles, count, ends);
    }

    /** The fixed direction of that number, of {@link #DARKNESS_STEPS}: from -pi (inclusive) to pi (exclusive). */
    private static double direction(int step) {
        return (step - DARKNESS_STEPS / 2) * DARKNESS_STEP;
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
            if (hit[i] != hit[j] || hit[i] < 0 || hit[i] >= wallIndexes.size()) {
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

        /** How far a ray in the direction (of unit length) gets among the first {@code walls} segments. */
        double nearest(double x, double y, List<Segment> segments, int walls) {
            double least = Double.POSITIVE_INFINITY;
            for (int s = 0; s < walls; s++) {
                least = Math.min(least, rayHit(ox, oy, x, y, segments.get(s)));
            }
            return least;
        }

        /** Which of the first {@code walls} segments a ray in the direction ends on, or -1 when on none. */
        int nearestWall(double x, double y, List<Segment> segments, int walls) {
            double least = Double.POSITIVE_INFINITY;
            int wall = -1;
            for (int s = 0; s < walls; s++) {
                double t = rayHit(ox, oy, x, y, segments.get(s));
                if (t < least) {
                    least = t;
                    wall = s;
                }
            }
            return wall;
        }

        /** The ray at exactly that angle, or -1 when none is. */
        private int at(double angle) {
            int i = firstFrom(angle);
            return i < count && angles[i] == angle ? i : -1;
        }

        /**
         * Marks the three rays cast by a point, at the angle {@code at} and a hair {@code before} and {@code after}
         * it, when the view turns there: the point is within {@code within} of the origin, the ray at it got as far
         * as the point, and the rays to either side of it ended on different things.
         */
        void turnAt(boolean[] turn, double at, double before, double after, double x, double y, double within) {
            int middle = at(at);
            int first = at(before);
            int last = at(after);
            if (middle < 0 || first < 0 || last < 0 || hit[first] == hit[last]) {
                return;
            }
            double distance = Math.hypot(x - ox, y - oy);
            if (distance > within + AT || nearest[middle] < distance - AT) {
                return;
            }
            turn[first] = true;
            turn[middle] = true;
            turn[last] = true;
        }

        /**
         * Marks the rays in the fixed directions ({@link #direction}) that ended inside a darkness, and the next such
         * ray to either side of each: between them the curve the view ends on begins or ends.
         */
        void turnsInDarkness(boolean[] turn) {
            int[] ray = new int[DARKNESS_STEPS];
            boolean[] ended = new boolean[DARKNESS_STEPS];
            for (int step = 0; step < DARKNESS_STEPS; step++) {
                ray[step] = at(direction(step));
                ended[step] = ray[step] >= 0 && hit[ray[step]] < 0;
            }
            for (int step = 0; step < DARKNESS_STEPS; step++) {
                if (ray[step] >= 0 && (ended[step] || ended[(step + 1) % DARKNESS_STEPS]
                        || ended[(step + DARKNESS_STEPS - 1) % DARKNESS_STEPS])) {
                    turn[ray[step]] = true;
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
     * Marks in {@code steps} the fixed directions ({@link #direction}) of the rays cast across a darkness: those
     * between its corners as the origin sees them and one more to either side, all of them when the origin is inside
     * it.
     */
    private static void across(double[] outline, boolean originInside, double ox, double oy, boolean[] steps) {
        if (originInside) {
            Arrays.fill(steps, true);
            return;
        }
        int corners = outline.length / 2;
        double[] mean = Polygon.center(outline);
        // A convex area seen from outside spans less than half a turn: measure the corners from its center.
        double center = Math.atan2(mean[1] - oy, mean[0] - ox);
        double from = 0;
        double to = 0;
        for (int corner = 0; corner < corners; corner++) {
            double a = normalize(Math.atan2(outline[2 * corner + 1] - oy, outline[2 * corner] - ox) - center);
            from = Math.min(from, a);
            to = Math.max(to, a);
        }
        int first = (int) Math.floor((center + from) / DARKNESS_STEP) - 1;
        int last = (int) Math.ceil((center + to) / DARKNESS_STEP) + 1;
        for (int step = first; step <= last; step++) {
            steps[Math.floorMod(step + DARKNESS_STEPS / 2, DARKNESS_STEPS)] = true;
        }
    }

    /** The angle as -pi (inclusive) to pi (exclusive). */
    private static double normalize(double angle) {
        double a = (angle + Math.PI) % (2 * Math.PI);
        return (a < 0 ? a + 2 * Math.PI : a) - Math.PI;
    }

    /**
     * How far along the ray (unit direction) the view ends in the darkness, or infinity when the ray misses it or
     * crosses less than its depth of it. The area is convex, so the ray is in it over a single stretch.
     * {@code entered[0]} is set to the side the ray goes in by, counted from the outline's first; to the number of
     * sides for an origin inside it.
     */
    private static double darknessStop(double ox, double oy, double dx, double dy, Darkness area,
                                       boolean originInside, int[] entered) {
        double[] outline = area.outline();
        int corners = outline.length / 2;
        double enter = Double.POSITIVE_INFINITY;
        double leave = 0;
        entered[0] = corners;
        for (int corner = 0; corner < corners; corner++) {
            double t = rayHit(ox, oy, dx, dy, Polygon.edge(outline, corner));
            if (t != Double.POSITIVE_INFINITY) {
                if (t < enter && !originInside) {
                    entered[0] = corner;
                }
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
}
