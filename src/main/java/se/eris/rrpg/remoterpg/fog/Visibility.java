package se.eris.rrpg.remoterpg.fog;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.stream.IntStream;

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
     * How many rays follow the view into darkness at most. Where the darknesses near would take more, as many as this
     * are cast evenly all the way round instead, closer to each other than {@link #DARKNESS_STEP}, and beside them only
     * those past the outermost corners of each darkness and through its nearest.
     */
    static final int MOST_DARKNESS_RAYS = 1800;
    /** How far apart the rays are then. */
    private static final double EVEN_STEP = 2 * Math.PI / MOST_DARKNESS_RAYS;
    /** Far more than rounding makes of a distance on the board. */
    private static final double ROUNDING = 1e-6;
    /**
     * How far outside the directions of a wall's ends rays are still tried against it, so that rounding never loses a hit;
     * far more than it takes.
     */
    private static final double BESIDE_WALL = 1e-4;
    /** Far more than rounding makes of how a direction and a wall one pixel long are turned to each other. */
    private static final double TURN_ROUNDING = 1e-9;
    /** A wall nearer the origin than this many board pixels is tried against all rays. */
    private static final double CLOSE = 1;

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
        rays.stopAt(segments, angles.ends());
        rays.stopIn(near, inside);
        double[] polygon = new double[n * 2];
        int[] hit = rays.hit;
        for (int i = 0; i < n; i++) {
            polygon[2 * i] = ox + rays.dx[i] * rays.nearest[i];
            polygon[2 * i + 1] = oy + rays.dy[i] * rays.nearest[i];
        }

        List<Glimpse> glimpses = glimpses(walls, wallIndexes, polygon, hit, n, ox, oy, radius);
        return new Sight(everyRay ? polygon : corners(polygon, hit, angles), glimpses);
    }

    /**
     * The polygon without the points that are no corners of it: where a ray ended on the same wall (or side of the
     * box) as the rays before and after it, between their ends on that wall's line. Rays are cast by every end of
     * every wall around, six a wall, and most end on a wall far in front of the one they were cast by: among some
     * hundred walls nine corners of ten are such points. The shape is the same without them, and everything that
     * walks its outline (the fog's cells, what is in view, the browsers that draw it) has that much less to walk.
     * Where the view ends inside a darkness it is a curve, followed ray by ray: those points all stay, unless the walls
     * around cast very many rays into it. Then those of the walls' rays are left out where the points kept are still
     * nearer to each other than {@link #EVEN_STEP}, but for where the view goes from one darkness to another.
     */
    private static double[] corners(double[] polygon, int[] hit, Angles rays) {
        int n = rays.count();
        double[] angles = rays.values();
        double[] darkness = rays.darkness();
        boolean crowded = Arrays.stream(hit).filter(Visibility::inDarkness).count() > 2 * MOST_DARKNESS_RAYS;
        double[] corners = new double[2 * n];
        int kept = 0;
        double last = Double.NEGATIVE_INFINITY;
        int next = 0;
        for (int i = 0; i < n; i++) {
            while (next < darkness.length && darkness[next] < angles[i]) {
                next++;
            }
            boolean ofDarkness = next < darkness.length && darkness[next] == angles[i];
            boolean close = i + 1 < n && angles[i + 1] - last < EVEN_STEP;
            int at = hit[i];
            if (at == hit[(i + n - 1) % n] && at == hit[(i + 1) % n]
                    && (!inDarkness(at) || crowded && close && !ofDarkness)) {
                continue;
            }
            last = angles[i];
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
     * ends, {@code ends}: each segment's first end, then its second. Those of the rays cast for the darknesses are in
     * {@code darkness} too, sorted.
     */
    private record Angles(double[] values, int count, double[] ends, double[] darkness) {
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
            return new Angles(angles, n, ends, new double[0]);
        }
        double[] extra = darknessAngles(near, inside, ox, oy);
        Arrays.sort(extra);
        angles = Arrays.copyOf(angles, n + extra.length);
        System.arraycopy(extra, 0, angles, n, extra.length);
        n += extra.length;
        Arrays.sort(angles, 0, n);
        return new Angles(angles, n, ends, extra);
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
     * between the two hits is in view. Where the rays are close to each other, or the wall near, the stretches of
     * several gaps in a row are taken together until they are long enough to count.
     */
    private static List<Glimpse> glimpses(List<Segment> walls, List<Integer> wallIndexes, double[] polygon, int[] hit,
                                          int n, double ox, double oy, double radius) {
        List<Glimpse> glimpses = new ArrayList<>();
        int first = 0;
        for (int i = 0; i < n; i++) {
            int j = (i + 1) % n;
            if (hit[i] != hit[j] || inDarkness(hit[i]) || hit[i] >= wallIndexes.size()) {
                first = j;
                continue;
            }
            // Most neighbors are a hair apart, three rays to an end of a wall: nothing of a wall is seen between them.
            if (shorterThan(polygon, i, j, MIN_SEEN_LENGTH)) {
                if (shorterThan(polygon, first, j, MIN_SEEN_LENGTH)) {
                    continue;
                }
            } else {
                first = i;
            }
            Segment face = insideCircle(new Segment(polygon[2 * first], polygon[2 * first + 1], polygon[2 * j],
                    polygon[2 * j + 1]), ox, oy, radius);
            first = j;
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

    /** Whether two points of the polygon are less than {@code length} apart. */
    private static boolean shorterThan(double[] polygon, int i, int j, double length) {
        return shorterThan(polygon[2 * i], polygon[2 * i + 1], polygon[2 * j], polygon[2 * j + 1], length);
    }

    /** Whether the points are less than {@code length} apart: told by the squares, without the root. */
    private static boolean shorterThan(double x1, double y1, double x2, double y2, double length) {
        double dx = x2 - x1;
        double dy = y2 - y1;
        return dx * dx + dy * dy < length * length;
    }

    /** Takes the rays from one, {@code from}, up to another, {@code to}, which is not among them. */
    private interface RayRange {
        void are(int from, int to);
    }

    /** Whether that is what a ray hit that ended inside a darkness, rather than at a wall. */
    private static boolean inDarkness(int hit) {
        return hit < 0;
    }

    /**
     * The rays from the origin in the order of their angles, and the nearest thing each has run into: the index of a
     * segment, or -1 for the first darkness, -2 for the second and so on.
     */
    private static final class Rays {

        /** How many rays next to each other are asked about together: whether a segment can end any of them nearer. */
        private static final int BLOCK = 64;
        /** From this angle on, a bit less than half a turn, a block's rays are too far apart to be asked about together. */
        private static final double WIDE = 3;

        private final double ox;
        private final double oy;
        private final double[] angles;
        private final int count;
        private final double[] dx;
        private final double[] dy;
        private final double[] nearest;
        private final int[] hit;
        /** For each block of rays, how far the one that reaches farthest does. */
        private final double[] farthest;
        /** For each block, the cosine of half the angle from its first ray to its last; 0 when {@link #WIDE}. */
        private final double[] narrow;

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
            int blocks = (count + BLOCK - 1) / BLOCK;
            farthest = new double[blocks];
            Arrays.fill(farthest, Double.POSITIVE_INFINITY);
            narrow = new double[blocks];
            for (int block = 0; block < blocks; block++) {
                double turn = angles[lastOf(block)] - angles[block * BLOCK];
                narrow[block] = turn < WIDE ? Math.cos(turn / 2) : 0;
            }
        }

        /** The last ray of the block. */
        private int lastOf(int block) {
            return Math.min((block + 1) * BLOCK, count) - 1;
        }

        /**
         * Ends each ray at the nearest segment it runs into, the first of those as near. {@code ends} are the angles of
         * the segments' ends from the origin, two for each, as the rays' angles were made of them. The nearest segments
         * go first: most of the others then lie behind them, for whole blocks of rays at once.
         */
        void stopAt(List<Segment> segments, double[] ends) {
            long[] order = new long[segments.size()];
            for (int s = 0; s < order.length; s++) {
                // The distance in the upper half and the index in the lower: sorted by one, then by the other.
                order[s] = (long) Float.floatToIntBits((float) segments.get(s).distanceTo(ox, oy)) << Integer.SIZE | s;
            }
            Arrays.sort(order);
            for (long next : order) {
                int s = (int) next;
                Segment segment = segments.get(s);
                towards(segment, ends[2 * s], ends[2 * s + 1], (from, to) -> stop(segment, s, from, to));
            }
        }

        /**
         * Ends the rays that run far enough into one of the darknesses there, when nothing nearer has ended them. The
         * ones that may end them nearest go first: most rays need not be tried against the others then.
         */
        void stopIn(List<Darkness> near, List<Boolean> inside) {
            double[] soonest = new double[near.size()];
            for (int d = 0; d < soonest.length; d++) {
                soonest[d] = soonestStop(near.get(d), inside.get(d));
            }
            double[] enter = new double[count];
            double[] leave = new double[count];
            IntStream.range(0, soonest.length).filter(d -> soonest[d] != Double.POSITIVE_INFINITY).boxed()
                    .sorted(Comparator.comparingDouble(d -> soonest[d]))
                    .forEach(d -> stopIn(d, near.get(d), inside.get(d), soonest[d], enter, leave));
        }

        /**
         * No ray ends in the darkness nearer than this; infinity when none can end there at all, as it is nowhere as
         * wide as its depth and the origin is outside it.
         */
        private double soonestStop(Darkness area, boolean originInside) {
            if (originInside) {
                return area.depth() - ROUNDING;
            }
            if (Polygon.width(area.outline()) < area.depth() - ROUNDING) {
                return Double.POSITIVE_INFINITY;
            }
            double distance = Double.POSITIVE_INFINITY;
            for (Segment side : Polygon.edges(area.outline())) {
                distance = Math.min(distance, side.distanceTo(ox, oy));
            }
            return distance + area.depth() - ROUNDING;
        }

        /**
         * Ends the rays that cross more than its depth of the darkness there, none of them nearer than {@code soonest}.
         * The area is convex, so a ray is in it over a single stretch, from the first side it meets to the last: worked
         * out in {@code enter} and {@code leave}, for every ray.
         */
        private void stopIn(int index, Darkness area, boolean originInside, double soonest, double[] enter,
                            double[] leave) {
            Arrays.fill(enter, originInside ? 0 : Double.POSITIVE_INFINITY);
            Arrays.fill(leave, 0);
            for (Segment side : Polygon.edges(area.outline())) {
                double a1 = Math.atan2(side.y1() - oy, side.x1() - ox);
                double a2 = Math.atan2(side.y2() - oy, side.x2() - ox);
                towards(side, a1, a2, (from, to) -> cross(side, soonest, enter, leave, from, to));
            }
            for (int i = 0; i < count; i++) {
                // From inside, a ray that meets no side is only rounding trouble (or meets the one the origin is on).
                double out = originInside && leave[i] == 0 ? Double.POSITIVE_INFINITY : leave[i];
                double stop = enter[i] + area.depth();
                if (out - enter[i] > area.depth() && stop < nearest[i]) {
                    nearest[i] = stop;
                    hit[i] = -1 - index;
                }
            }
        }

        private void cross(Segment side, double soonest, double[] enter, double[] leave, int from, int to) {
            for (int i = from; i < to; i++) {
                if (nearest[i] <= soonest) {
                    continue;
                }
                double t = rayHit(ox, oy, dx[i], dy[i], side);
                if (t != Double.POSITIVE_INFINITY) {
                    enter[i] = Math.min(enter[i], t);
                    leave[i] = Math.max(leave[i], t);
                }
            }
        }

        /** Tells the rays that may meet the segment, whose ends are at the angles {@code a1} and {@code a2}. */
        private void towards(Segment s, double a1, double a2, RayRange rays) {
            if (s.distanceTo(ox, oy) < CLOSE) {
                rays.are(0, count);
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
                rays.are(firstFrom(from + shift), firstFrom(to + shift));
            }
        }

        private void stop(Segment s, int index, int from, int to) {
            for (int block = from / BLOCK; block * BLOCK < to; block++) {
                if (isBehind(s, block)) {
                    continue;
                }
                int end = Math.min(to, lastOf(block) + 1);
                for (int i = Math.max(from, block * BLOCK); i < end; i++) {
                    double t = rayHit(ox, oy, dx[i], dy[i], s);
                    if (t < nearest[i] || t == nearest[i] && index < hit[i]) {
                        nearest[i] = t;
                        hit[i] = index;
                    }
                }
                double far = 0;
                for (int i = block * BLOCK; i <= lastOf(block); i++) {
                    far = Math.max(far, nearest[i]);
                }
                farthest[block] = far;
            }
        }

        /**
         * Whether the segment lies behind what has ended the rays of the block, for all of them. Along a ray its line is
         * {@code across / turn} away, where {@code across} is the same for all rays and {@code turn} is linear in the
         * direction: no direction between the first ray's and the last's has a larger one than the larger of theirs,
         * but for how far the arc between them bulges.
         */
        private boolean isBehind(Segment s, int block) {
            double sx = s.x2() - s.x1();
            double sy = s.y2() - s.y1();
            double across = (s.x1() - ox) * sy - (s.y1() - oy) * sx;
            int first = block * BLOCK;
            int last = lastOf(block);
            double firstTurn = dx[first] * sy - dy[first] * sx;
            double lastTurn = dx[last] * sy - dy[last] * sx;
            double turn = Math.max(0, across < 0 ? Math.max(-firstTurn, -lastTurn) : Math.max(firstTurn, lastTurn));
            // A hair more than it can be, whatever rounding does.
            double most = turn / narrow[block] + TURN_ROUNDING * (Math.abs(sx) + Math.abs(sy));
            return farthest[block] * most < Math.abs(across);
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
     * The directions of the rays cast across the darknesses, normalized to -pi..pi: those of each, or when they are too
     * many {@link #evenAngles}.
     */
    private static double[] darknessAngles(List<Darkness> near, List<Boolean> inside, double ox, double oy) {
        double[] angles = new double[MOST_DARKNESS_RAYS];
        int n = 0;
        boolean allRound = false;
        for (int d = 0; d < near.size(); d++) {
            double[] extra = darknessAngles(near.get(d).outline(), inside.get(d), allRound, ox, oy);
            if (n + extra.length > MOST_DARKNESS_RAYS) {
                return evenAngles(near, inside, ox, oy);
            }
            System.arraycopy(extra, 0, angles, n, extra.length);
            n += extra.length;
            allRound |= inside.get(d);
        }
        return Arrays.copyOf(angles, n);
    }

    /**
     * Directions all the way round, {@link #EVEN_STEP} apart, and for each darkness that the origin is outside, a hair to
     * either side of its outermost corners, where the view goes by, and through the corner nearest: so the view reaches
     * no further into it than its depth there either.
     */
    private static double[] evenAngles(List<Darkness> near, List<Boolean> inside, double ox, double oy) {
        double[] angles = new double[MOST_DARKNESS_RAYS + 5 * near.size()];
        int n = 0;
        for (int i = 0; i < MOST_DARKNESS_RAYS; i++) {
            angles[n++] = -Math.PI + i * EVEN_STEP;
        }
        for (int d = 0; d < near.size(); d++) {
            if (!inside.get(d)) {
                Span span = Span.of(near.get(d).outline(), ox, oy);
                for (double outermost : new double[]{span.from(), span.to()}) {
                    angles[n++] = normalize(span.center() + outermost - EPSILON);
                    angles[n++] = normalize(span.center() + outermost + EPSILON);
                }
                angles[n++] = span.nearest();
            }
        }
        return Arrays.copyOf(angles, n);
    }

    /**
     * The directions a darkness lies in, seen from outside it: {@code from} and {@code to} as measured from its center,
     * and that of its corner {@code nearest}.
     */
    private record Span(double center, double from, double to, double nearest) {

        /** All the way round. */
        private static final Span ALL = new Span(0, -Math.PI, Math.PI, 0);

        private static Span of(double[] outline, double ox, double oy) {
            double[] mean = Polygon.center(outline);
            // A convex area seen from outside spans less than half a turn: measure the corners from its center.
            double center = Math.atan2(mean[1] - oy, mean[0] - ox);
            double from = 0;
            double to = 0;
            double nearest = center;
            double distance = Double.POSITIVE_INFINITY;
            for (int corner = 0; corner < outline.length / 2; corner++) {
                double dx = outline[2 * corner] - ox;
                double dy = outline[2 * corner + 1] - oy;
                double angle = Math.atan2(dy, dx);
                double a = normalize(angle - center);
                from = Math.min(from, a);
                to = Math.max(to, a);
                if (dx * dx + dy * dy < distance) {
                    distance = dx * dx + dy * dy;
                    nearest = angle;
                }
            }
            return new Span(center, from, to, nearest);
        }
    }

    /**
     * The directions of the rays cast across a darkness, normalized to -pi..pi: through each corner (and a hair to
     * either side) and evenly spaced between, all the way round when the origin is inside it. Those of all darknesses
     * that it is inside are the same, and left out when there are rays {@code allRound} already.
     */
    private static double[] darknessAngles(double[] outline, boolean originInside, boolean allRound, double ox,
                                           double oy) {
        int corners = outline.length / 2;
        Span span = originInside ? Span.ALL : Span.of(outline, ox, oy);
        double width = span.to() - span.from();
        int steps = originInside && allRound ? -1 : (int) Math.ceil(width / DARKNESS_STEP);
        double[] angles = new double[steps + 1 + 3 * corners];
        int n = 0;
        for (int i = 0; i <= steps; i++) {
            angles[n++] = normalize(span.center() + span.from() + width * i / steps);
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
