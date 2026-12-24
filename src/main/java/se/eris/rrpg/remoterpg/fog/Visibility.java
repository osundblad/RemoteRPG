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
 * Nothing beyond the radius counts, and the polygon has a corner only where the view itself turns, each written in
 * one way whatever makes it (see {@link #inView} and {@link #turns}): it is the same polygon, and the same stretches
 * of wall, whatever lies out of view.
 */
public final class Visibility {

    /** A hair (as an angle): how far to either side of an end of a wall the two rays beside it are cast. */
    static final double EPSILON = 1e-5;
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
     * In how many of those directions, evenly spread, a ray is cast whatever is there: between two rays cast by what
     * is in view there is then never half a turn or more, and the polygon begins in the first of them.
     */
    private static final int QUARTERS = 4;
    /**
     * The numbers of a polygon are whole parts of a board pixel, one in this many: the same corner worked out in two
     * ways (as the end of a wall, as where two walls cross) differs in its last bits, and is the same number so.
     */
    private static final double PARTS = 65536;
    /** Two walls whose directions differ by less than this (as an angle) are one straight line. */
    private static final double STRAIGHT = 1e-9;
    /** How near (board pixels) to a corner a ray in a fixed direction may end on a wall and be no corner of its own. */
    private static final double RIGHT_BY = 0.01;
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
     * in view; and how near a point a wall goes through it.
     */
    private static final double AT = 1e-6;
    /** How much further (board pixels) than a ray got the corners made of the rays may reach in its direction. */
    private static final double BEYOND_A_RAY = 0.01;
    /** How many rays to either side of one are looked at for how far the view goes beside it. */
    private static final int BESIDE_MOST = 64;
    /**
     * How near a wall (board pixels) is on it: from nearer than this the rays a hair apart no longer tell the wall's
     * two sides apart. A move that a wall stops ends ten times as far from it.
     */
    private static final double ON_A_WALL = 1e-4;
    /**
     * The most places where walls cross sides of darknesses that rays are cast at for one view: a map has some tens.
     * Among more than that no ray is cast at any of them, so that what a view costs is bounded by the walls and the
     * darknesses around, not by how many times they cross. The view is then cut short, never longer, where a wall
     * goes into a darkness between two of the fixed directions.
     */
    static final int MOST_CROSSINGS = 2000;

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

        /** The stretches of wall in view, each with its wall of {@code walls}: those the view was worked out of. */
        public List<Reach.Face> faces(List<Segment> walls) {
            return glimpses.stream()
                    .map(glimpse -> new Reach.Face(walls.get(glimpse.wall()), glimpse.from(), glimpse.to())).toList();
        }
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
        for (Segment wall : segments) {
            if (wall.distanceSquaredTo(ox, oy) <= ON_A_WALL * ON_A_WALL) {
                // On a wall there is no side of it to look from: nothing is seen, along the wall neither.
                return new Sight(new double[0], List.of());
            }
        }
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

        double[] crossings = crossings(segments, inReach, near);
        Angles angles = rayAngles(segments, near, inside, crossings, ox, oy);
        int n = angles.count();

        Rays rays = new Rays(ox, oy, angles.values(), n);
        double[] ends = angles.ends();
        for (int s = 0; s < segments.size(); s++) {
            rays.stopAt(segments.get(s), s, ends[2 * s], ends[2 * s + 1]);
        }
        double[] polygon = new double[n * 2];
        int[] hit = rays.hit;
        int[] entered = new int[1];
        double[] from = new double[1];
        for (int i = 0; i < n; i++) {
            double dx = rays.dx[i];
            double dy = rays.dy[i];
            double nearest = rays.nearest[i];
            double first = Double.POSITIVE_INFINITY;
            for (int d = 0; d < near.size(); d++) {
                double t = darknessStop(ox, oy, dx, dy, near.get(d), inside.get(d), entered, from);
                first = Math.min(first, from[0]);
                // Before what the ray ended on, not at it: a wall along the side of a darkness is seen, whichever of
                // the two the last bits put first
                if (t < nearest - AT && t < radius) {
                    nearest = t;
                    // Which darkness, and the side of it the ray went in by: the curve the view ends on turns where
                    // either changes.
                    hit[i] = -1 - (d * (sides + 1) + entered[0]);
                }
            }
            // A darkness the ray got to is in view there, whether the view ends in it or goes on through it
            // Not one that begins where the ray ended, as one drawn to the line of the wall it ended on does
            rays.met[i] = hit[i] < 0 || (first < nearest - AT && first < radius);
            rays.nearest[i] = nearest;
            polygon[2 * i] = ox + dx * nearest;
            polygon[2 * i + 1] = oy + dy * nearest;
        }

        Marks marks = new Marks(n);
        inView(rays, marks, polygon, segments, inReach, ends, near, crossings, sides, radius);
        Seen seen = new Seen(walls, wallIndexes, ox, oy, radius);
        double[] corners = turns(rays, polygon, segments, inReach, marks, seen);
        if (!everyRay && !rays.holds(corners, near.isEmpty() ? 2 * EPSILON : DARKNESS_STEP)) {
            // The corners reach further than a ray got: whatever made them do so, the view is where the rays ended
            corners = new double[2 * n];
            for (int i = 0; i < corners.length; i++) {
                corners[i] = whole(polygon[i]);
            }
        }
        return new Sight(everyRay ? polygon : corners, seen.glimpses());
    }

    /**
     * What is known of the rays once they have ended: which were cast by something in view, and where the view turns.
     */
    private static final class Marks {

        /** The rays cast by what is in view: the others say something of what is not, and nothing is made of them. */
        private final boolean[] cast;
        /** The rays whose own end is a corner of the view. */
        private final boolean[] own;
        /**
         * Those of them in the fixed directions that ended on a wall: such a corner is nothing of the shape where
         * another corner is (see {@link Corners#closed}).
         */
        private final boolean[] along;
        /** The rays cast at a point in view where a wall crosses a side of a darkness ({@link #crossings}). */
        private final boolean[] into;
        /** The rays cast at a point that is a corner of the view: the point itself, to the bit, {@code x}, {@code y}. */
        private final boolean[] at;
        private final double[] x;
        private final double[] y;

        Marks(int rays) {
            cast = new boolean[rays];
            own = new boolean[rays];
            along = new boolean[rays];
            into = new boolean[rays];
            at = new boolean[rays];
            x = new double[rays];
            y = new double[rays];
        }

        void corner(int ray, double cornerX, double cornerY) {
            at[ray] = true;
            x[ray] = cornerX;
            y[ray] = cornerY;
        }
    }

    /**
     * Marks the rays cast by what is in view, and where the view turns. Rays are cast by every end of every wall and
     * every corner of every darkness around, three each, and most of those ends are out of view: behind a wall, or
     * further into a darkness than the view goes. Where such a ray ended is in view, but that a ray was cast there
     * says something of what is not, so nothing is made of it. The rays cast by what is in view are
     * <ul>
     * <li>the three by an end of a wall that the ray cast at it got as far as. The view turns there unless the rays
     * a hair to either side of it ended on one straight line through it (one wall, or two that go on in each other's
     * direction): the corner is the end itself, and where the view goes on past it, to something beyond or in front,
     * also the point the ray on that side ended at;</li>
     * <li>the three by a corner of a darkness that the ray cast at it got as far as, where a ray beside it ended in
     * that darkness: each a corner when the rays to either side ended on different things;</li>
     * <li>the three by a point where a wall crosses a side of a darkness ({@link #crossings}) that the ray cast at it
     * got as far as: the point is a corner when the rays to either side ended on different things, as where the
     * view leaves the wall for the darkness;</li>
     * <li>the rays in the fixed directions ({@link #DARKNESS_STEP}) that ended in a darkness, the next such ray to
     * either side of each, and the fixed directions to either side of any other corner that lies in a darkness and
     * of any crossing of a wall and a darkness in view: the curve the view ends on there is followed along them,
     * each a corner;</li>
     * <li>the rays in four fixed directions, a quarter of a turn apart, which are cast whatever is there: no
     * corners.</li>
     * </ul>
     * A corner where two walls meet is written as that one point whether they end there or go on behind each other
     * (see {@link #between}), and whatever else begins there.
     *
     * @param polygon where each ray ended, which a ray at a crossing is set right in (see {@link Rays#crossing})
     * @param inReach how many of the segments are walls: the four after them are the sides of the box
     * @param sides   the most sides a darkness near has, as the rays that ended in one say which (see {@link #sight})
     */
    private static void inView(Rays rays, Marks marks, double[] polygon, List<Segment> segments, int inReach,
                               double[] ends, List<Darkness> near, double[] crossings, int sides, double radius) {
        for (int s = 0; s < segments.size(); s++) {
            Segment segment = segments.get(s);
            // A corner of the box lies beyond the radius, as it is meant to
            double within = s < inReach ? radius : Double.POSITIVE_INFINITY;
            double a1 = ends[2 * s];
            double a2 = ends[2 * s + 1];
            rays.end(marks, inTurn(a1), inTurn(a1 - EPSILON), inTurn(a1 + EPSILON), segment.x1(), segment.y1(),
                    within, segments);
            rays.end(marks, inTurn(a2), inTurn(a2 - EPSILON), inTurn(a2 + EPSILON), segment.x2(), segment.y2(),
                    within, segments);
        }
        for (int d = 0; d < near.size(); d++) {
            double[] outline = near.get(d).outline();
            // The rays that ended in this darkness, by any side of it
            int from = -1 - (d * (sides + 1) + sides);
            int to = -1 - d * (sides + 1);
            for (int corner = 0; corner < outline.length / 2; corner++) {
                double x = outline[2 * corner];
                double y = outline[2 * corner + 1];
                double a = Math.atan2(y - rays.oy, x - rays.ox);
                rays.darkCorner(marks, inTurn(a), normalize(a - EPSILON), normalize(a + EPSILON), x, y, radius, from,
                        to);
            }
        }
        for (int c = 0; c < crossings.length; c += 2) {
            double a = Math.atan2(crossings[c + 1] - rays.oy, crossings[c] - rays.ox);
            rays.crossing(marks, polygon, inTurn(a), normalize(a - EPSILON), normalize(a + EPSILON), crossings[c],
                    crossings[c + 1], segments);
        }
        for (int quarter = 0; quarter < QUARTERS; quarter++) {
            int ray = rays.at(direction(quarter * (DARKNESS_STEPS / QUARTERS)));
            if (ray >= 0) {
                marks.cast[ray] = true;
            }
        }
        if (!near.isEmpty()) {
            rays.inDarkness(marks);
        }
    }

    /**
     * The corners of the view, and through {@code seen} the stretches of wall in it, made of the rays cast by what is
     * in view alone ({@link #inView}): the corners marked at those, and between two of them that ended on different
     * walls the corners where the nearest wall is crossed by the next, which no ray is cast by. No end of a wall in
     * view lies between two such rays, so between them the view ends on one wall after another, each from one
     * crossing to the next. They begin in the first fixed direction, whatever is there.
     * <p>
     * So the polygon and the stretches are made of what is in view alone: a wall behind another, beyond the radius or
     * further into a darkness than the view goes changes nothing of them. Among some hundred walls nine of ten
     * points where a ray ended are no corners, and everything that walks the outline (the fog's cells, what is in
     * view, the browsers that draw it) has that much less to walk.
     *
     * @param inReach how many of the segments are walls: the four after them are the sides of the box
     */
    private static double[] turns(Rays rays, double[] polygon, List<Segment> segments, int inReach, Marks marks,
                                  Seen seen) {
        int n = rays.count;
        int first = rays.at(direction(0));
        if (first < 0) {
            return new double[0]; // cannot be: a ray is cast there whatever is around
        }
        Corners corners = new Corners(n);
        int i = first;
        do {
            if (marks.at[i]) {
                corners.add(marks.x[i], marks.y[i]);
            } else if (marks.own[i]) {
                corners.add(polygon[2 * i], polygon[2 * i + 1], marks.along[i]);
            }
            int j = (i + 1) % n;
            while (!marks.cast[j]) {
                j = (j + 1) % n;
            }
            between(corners, seen, rays, polygon, i, j, segments, inReach);
            i = j;
        } while (i != first);
        return corners.closed();
    }

    /** The corners of a view as they are found, in order: x0, y0, x1, y1, ... */
    private static final class Corners {

        private double[] numbers;
        /** The corners where a ray in a fixed direction ended on a wall ({@link Marks#along}). */
        private boolean[] along;
        private int count;

        Corners(int room) {
            numbers = new double[2 * Math.max(4, room)];
            along = new boolean[numbers.length / 2];
        }

        void add(double x, double y) {
            add(x, y, false);
        }

        void add(double x, double y, boolean alongAWall) {
            if (count == numbers.length) {
                numbers = Arrays.copyOf(numbers, 2 * count);
                along = Arrays.copyOf(along, count);
            }
            along[count / 2] = alongAWall;
            numbers[count++] = x;
            numbers[count++] = y;
        }

        /**
         * The polygon: each number a whole count of the parts of a board pixel ({@link #PARTS}), and a corner once
         * where it was found twice on end. Where a ray in a fixed direction ended on a wall right by another corner,
         * that corner alone is one: it is where the view turns, to the bit, and the two would be told apart only by
         * what cast them.
         */
        double[] closed() {
            double[] polygon = new double[count];
            int n = 0;
            for (int i = 0; i < count; i += 2) {
                if (along[i / 2] && (by(i, (i + count - 2) % count) || by(i, (i + 2) % count))) {
                    continue;
                }
                double x = whole(numbers[i]);
                double y = whole(numbers[i + 1]);
                if (n == 0 || polygon[n - 2] != x || polygon[n - 1] != y) {
                    polygon[n++] = x;
                    polygon[n++] = y;
                }
            }
            if (n > 2 && polygon[0] == polygon[n - 2] && polygon[1] == polygon[n - 1]) {
                n -= 2;
            }
            return Arrays.copyOf(polygon, n);
        }

        /** Whether the corner next to one is another kind of corner, and right by it. */
        private boolean by(int corner, int next) {
            return !along[next / 2] && Math.abs(numbers[corner] - numbers[next]) <= RIGHT_BY
                    && Math.abs(numbers[corner + 1] - numbers[next + 1]) <= RIGHT_BY;
        }
    }

    /**
     * The number as a whole count of the parts of a board pixel ({@link #PARTS}), the nearest; never the zero with a
     * minus sign, which is other bytes.
     */
    static double whole(double number) {
        return Math.rint(number * PARTS) / PARTS + 0.0;
    }

    /**
     * What is in view between two rays cast by what is in view, with no other such ray between them: the stretch of
     * the wall both ended on; or, when they ended on different walls, the corners where the nearest wall is crossed by
     * the next, and the stretch of each wall between two of them, from the wall the first ray ended on to the one the
     * second did. Nothing where either ended on no wall, or where they are no more than the rays a hair to either
     * side of one end apart.
     */
    private static void between(Corners corners, Seen seen, Rays rays, double[] polygon, int i, int j,
                                List<Segment> segments, int inReach) {
        int current = rays.hit[i];
        int last = rays.hit[j];
        if (current < 0 || current >= inReach || last < 0 || last >= inReach) {
            return;
        }
        double sx = polygon[2 * i];
        double sy = polygon[2 * i + 1];
        if (current == last) {
            seen.add(current, sx, sy, polygon[2 * j], polygon[2 * j + 1]);
            return;
        }
        // All the way round from the last ray to the first
        double gap = rays.angles[j] - rays.angles[i] + (j <= i ? 2 * Math.PI : 0);
        if (gap <= 2 * EPSILON) {
            return;
        }
        double fromX = rays.dx[i];
        double fromY = rays.dy[i];
        double toX = rays.dx[j];
        double toY = rays.dy[j];
        // Each wall is the nearest once at most between two rays: no more crossings than walls
        for (int step = 0; step < inReach; step++) {
            if (current == last) {
                seen.add(current, sx, sy, polygon[2 * j], polygon[2 * j + 1]);
                return;
            }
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
                return; // none, or one behind another wall: nothing the view turns at
            }
            corners.add(first[0], first[1]);
            seen.add(current, sx, sy, first[0], first[1]);
            sx = first[0];
            sy = first[1];
            // What is nearest a little further round is what the view goes on along
            fromX = firstX / length - firstY / length * PAST;
            fromY = firstY / length + firstX / length * PAST;
            if (fromX * toY - fromY * toX <= 0) {
                return; // the second ray comes first, and it tells
            }
            current = rays.nearestWall(fromX, fromY, segments, inReach);
            if (current < 0) {
                return;
            }
        }
    }

    /**
     * The stretches of wall in view, as they are found on the way round: one that goes on where the last one of the
     * same wall ended is one stretch with it, so a stretch is as long as it is in view, however many rays ended on it.
     */
    private static final class Seen {

        private final List<Segment> walls;
        private final List<Integer> wallIndexes;
        private final double ox;
        private final double oy;
        private final double radius;
        private final List<Glimpse> glimpses = new ArrayList<>();
        /** The stretch being found: of this segment (none: -1), from and to these points. */
        private int segment = -1;
        private double x1;
        private double y1;
        private double x2;
        private double y2;
        /** The first stretch found (none yet: -1): the last one may go on into it, where the way round began. */
        private int firstSegment = -1;
        private double firstX1;
        private double firstY1;
        private double firstX2;
        private double firstY2;

        /** {@code wallIndexes}: the wall of {@code walls} each segment is cut from. */
        Seen(List<Segment> walls, List<Integer> wallIndexes, double ox, double oy, double radius) {
            this.walls = walls;
            this.wallIndexes = wallIndexes;
            this.ox = ox;
            this.oy = oy;
            this.radius = radius;
        }

        /** The stretch between the two points of the wall the segment is cut from is in view. */
        void add(int of, double fromX, double fromY, double toX, double toY) {
            if (of == segment && Math.abs(fromX - x2) <= AT && Math.abs(fromY - y2) <= AT) {
                x2 = toX;
                y2 = toY;
                return;
            }
            done();
            segment = of;
            x1 = fromX;
            y1 = fromY;
            x2 = toX;
            y2 = toY;
        }

        private void done() {
            if (segment < 0) {
                return;
            }
            int of = segment;
            segment = -1;
            if (firstSegment < 0) {
                firstSegment = of;
                firstX1 = x1;
                firstY1 = y1;
                firstX2 = x2;
                firstY2 = y2;
                return;
            }
            stretch(of, x1, y1, x2, y2);
        }

        private void stretch(int of, double x1, double y1, double x2, double y2) {
            // A wall that only touches the view at a point is not seen at all.
            if (shorterThan(x1, y1, x2, y2, MIN_SEEN_LENGTH)) {
                return;
            }
            Segment face = insideCircle(new Segment(x1, y1, x2, y2), ox, oy, radius);
            if (face == null || shorterThan(face.x1(), face.y1(), face.x2(), face.y2(), MIN_SEEN_LENGTH)) {
                return;
            }
            int index = wallIndexes.get(of);
            Segment wall = walls.get(index);
            double a = wall.along(face.x1(), face.y1());
            double b = wall.along(face.x2(), face.y2());
            glimpses.add(new Glimpse(index, Math.min(a, b), Math.max(a, b)));
        }

        /**
         * The stretches found. The way round ends where it began: a stretch in view there is one, though it was found
         * in two parts, the first of all and the last.
         */
        List<Glimpse> glimpses() {
            if (firstSegment >= 0 && segment == firstSegment && Math.abs(x2 - firstX1) <= AT
                    && Math.abs(y2 - firstY1) <= AT) {
                stretch(segment, x1, y1, firstX2, firstY2);
                segment = -1;
            } else {
                done();
                if (firstSegment >= 0) {
                    stretch(firstSegment, firstX1, firstY1, firstX2, firstY2);
                }
            }
            firstSegment = -1;
            return glimpses;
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
     * Where the first {@code walls} segments cross the sides of the darknesses near: x0, y0, x1, y1, ... A wall that
     * goes into a darkness is seen as far as the view goes there, and its end in the darkness is out of view: by the
     * crossing the view leaves the wall, though no end of a wall and no corner of a darkness is there. Not the
     * crossings at an end of the wall or at a corner of the darkness, which cast rays of their own. None at all when
     * there are more than {@link #MOST_CROSSINGS}.
     */
    private static double[] crossings(List<Segment> segments, int walls, List<Darkness> near) {
        double[] points = new double[0];
        int n = 0;
        for (Darkness area : near) {
            double[] outline = area.outline();
            Box box = Box.of(outline);
            for (int s = 0; s < walls; s++) {
                Segment wall = segments.get(s);
                if (Math.max(wall.x1(), wall.x2()) < box.minX() || Math.min(wall.x1(), wall.x2()) > box.maxX()
                        || Math.max(wall.y1(), wall.y2()) < box.minY() || Math.min(wall.y1(), wall.y2()) > box.maxY()) {
                    continue; // most walls lie to one side of the area
                }
                double wx = wall.x2() - wall.x1();
                double wy = wall.y2() - wall.y1();
                double length = Math.hypot(wx, wy);
                for (int corner = 0; corner < outline.length / 2; corner++) {
                    Segment side = Polygon.edge(outline, corner);
                    double sx = side.x2() - side.x1();
                    double sy = side.y2() - side.y1();
                    double across = wx * sy - wy * sx;
                    double sideLength = Math.hypot(sx, sy);
                    if (Math.abs(across) <= STRAIGHT * length * sideLength) {
                        continue; // along the side: its ends are what is seen of it
                    }
                    double t = ((side.x1() - wall.x1()) * sy - (side.y1() - wall.y1()) * sx) / across * length;
                    double u = ((side.x1() - wall.x1()) * wy - (side.y1() - wall.y1()) * wx) / across * sideLength;
                    if (t <= AT || t >= length - AT || u <= AT || u >= sideLength - AT) {
                        continue;
                    }
                    if (n == 2 * MOST_CROSSINGS) {
                        return new double[0];
                    }
                    if (n == points.length) {
                        points = Arrays.copyOf(points, Math.max(8, 2 * n));
                    }
                    points[n++] = wall.x1() + wx * (t / length);
                    points[n++] = wall.y1() + wy * (t / length);
                }
            }
        }
        return Arrays.copyOf(points, n);
    }

    /**
     * The angles to cast rays at: at both ends of every segment and just beside them, in four fixed directions a
     * quarter of a turn apart, at the corners of the darknesses near and just beside them, at the crossings of walls
     * and darknesses and just beside them, and across each darkness in the fixed directions; sorted, each once (walls
     * that meet share an end).
     */
    private static @NonNull Angles rayAngles(List<Segment> segments, List<Darkness> near, List<Boolean> inside,
                                             double[] crossings, double ox, double oy) {
        double[] ends = new double[segments.size() * 2];
        int end = 0;
        for (Segment s : segments) {
            ends[end++] = Math.atan2(s.y1() - oy, s.x1() - ox);
            ends[end++] = Math.atan2(s.y2() - oy, s.x2() - ox);
        }
        double[] sorted = ends.clone();
        Arrays.sort(sorted);
        double[] beside = withNeighbors(sorted);
        int n = beside.length;
        double[] angles = Arrays.copyOf(beside, n + QUARTERS);
        for (int i = 0; i < n; i++) {
            angles[i] = inTurn(angles[i]);
        }
        for (int quarter = 0; quarter < QUARTERS; quarter++) {
            angles[n++] = direction(quarter * (DARKNESS_STEPS / QUARTERS));
        }
        if (!near.isEmpty()) {
            boolean[] steps = new boolean[DARKNESS_STEPS];
            int corners = 0;
            for (int d = 0; d < near.size(); d++) {
                corners += near.get(d).outline().length / 2;
                across(near.get(d).outline(), inside.get(d), ox, oy, steps);
            }
            angles = Arrays.copyOf(angles, n + 3 * corners + 3 * crossings.length / 2 + DARKNESS_STEPS);
            for (int c = 0; c < crossings.length; c += 2) {
                double a = Math.atan2(crossings[c + 1] - oy, crossings[c] - ox);
                angles[n++] = normalize(a - EPSILON);
                angles[n++] = inTurn(a);
                angles[n++] = normalize(a + EPSILON);
            }
            for (Darkness area : near) {
                double[] outline = area.outline();
                for (int corner = 0; corner < outline.length / 2; corner++) {
                    double a = Math.atan2(outline[2 * corner + 1] - oy, outline[2 * corner] - ox);
                    angles[n++] = normalize(a - EPSILON);
                    angles[n++] = inTurn(a);
                    angles[n++] = normalize(a + EPSILON);
                }
            }
            for (int step = 0; step < DARKNESS_STEPS; step++) {
                if (steps[step]) {
                    angles[n++] = direction(step);
                }
            }
        }
        Arrays.sort(angles, 0, n);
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
        /** The rays that got to a darkness before they ended. */
        private final boolean[] met;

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
            met = new boolean[count];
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
            // The rays' angles lie within one turn; the segment's go beyond it either way, as far as it spans.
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
         * The three rays cast by an end of a wall at ({@code x}, {@code y}), at the angle {@code at} and a hair
         * {@code before} and {@code after} it: marked as cast by something in view when the end is within
         * {@code within} of the origin and the ray at it got as far, and the corners of the view there marked too
         * (see {@link #inView}).
         */
        void end(Marks marks, double at, double before, double after, double x, double y, double within,
                 List<Segment> segments) {
            int middle = at(at);
            int first = at(before);
            int last = at(after);
            if (middle < 0 || first < 0 || last < 0) {
                return;
            }
            double distance = Math.hypot(x - ox, y - oy);
            if (distance > within + AT || nearest[middle] < distance - AT) {
                return;
            }
            marks.cast[first] = true;
            marks.cast[middle] = true;
            marks.cast[last] = true;
            // Whether the view ends, to either side of the end, on something that goes through it
            boolean left = through(hit[first], x, y, segments);
            boolean right = through(hit[last], x, y, segments);
            if (left && right) {
                // One wall to both sides that ends here: from very near its end a ray a hair past the end still
                // counts as ending on it (see rayHit), and the view turns at the end all the same
                if (hit[first] == hit[last] ? endsAt(segments.get(hit[first]), x, y)
                        : !straight(segments.get(hit[first]), segments.get(hit[last]))) {
                    marks.corner(middle, x, y);
                }
            } else if (left) {
                marks.corner(middle, x, y);
                marks.own[last] = nearest[last] >= distance - AT;
            } else if (right) {
                // A ray that ended before it got as far as the end tells nothing of the view past the end: what it
                // ended on has corners of its own
                marks.own[first] = nearest[first] >= distance - AT;
                marks.corner(middle, x, y);
            }
        }

        /** Whether what a ray ended on ({@link #hit}) is a segment that goes through the point. */
        private static boolean through(int ended, double x, double y, List<Segment> segments) {
            return ended >= 0 && segments.get(ended).distanceSquaredTo(x, y) <= AT * AT;
        }

        /** Whether the point is an end of the segment. */
        private static boolean endsAt(Segment s, double x, double y) {
            return Math.hypot(s.x1() - x, s.y1() - y) <= AT || Math.hypot(s.x2() - x, s.y2() - y) <= AT;
        }

        /** Whether the two segments lie in one direction: the same one, or two that go on in each other's line. */
        private static boolean straight(Segment a, Segment b) {
            double ax = a.x2() - a.x1();
            double ay = a.y2() - a.y1();
            double bx = b.x2() - b.x1();
            double by = b.y2() - b.y1();
            return Math.abs(ax * by - ay * bx) <= STRAIGHT * Math.hypot(ax, ay) * Math.hypot(bx, by);
        }

        /**
         * The three rays cast by a corner of a darkness, as {@link #end}: marked as cast by something in view when
         * the corner is in view and one of the rays beside it ended in that darkness ({@link #hit} from {@code from}
         * to {@code to}), and each of them a corner of the view when those two ended on different things.
         */
        void darkCorner(Marks marks, double at, double before, double after, double x, double y, double within,
                        int from, int to) {
            int middle = at(at);
            int first = at(before);
            int last = at(after);
            if (middle < 0 || first < 0 || last < 0) {
                return;
            }
            double distance = Math.hypot(x - ox, y - oy);
            if (distance > within + AT || nearest[middle] < distance - AT) {
                return;
            }
            if ((hit[first] < from || hit[first] > to) && (hit[last] < from || hit[last] > to)) {
                return;
            }
            marks.cast[first] = true;
            marks.cast[middle] = true;
            marks.cast[last] = true;
            if (hit[first] != hit[last]) {
                // In this darkness, or past it: not what ended before it got as far as the corner (see end)
                marks.own[first] = (hit[first] >= from && hit[first] <= to) || nearest[first] >= distance - AT;
                marks.own[middle] = true;
                marks.own[last] = (hit[last] >= from && hit[last] <= to) || nearest[last] >= distance - AT;
            }
        }

        /**
         * The three rays cast by a point where a wall crosses a side of a darkness, as {@link #end}: marked as cast
         * by something in view when the ray at it got as far, and the point a corner of the view when the rays to
         * either side of it ended on different things. The ray at such a corner ended on the wall or in the darkness
         * as its last bits fell: it is set to have ended on the wall, at the point, so the wall is seen as far as that.
         */
        void crossing(Marks marks, double[] polygon, double at, double before, double after, double x, double y,
                      List<Segment> segments) {
            int middle = at(at);
            int first = at(before);
            int last = at(after);
            if (middle < 0 || first < 0 || last < 0) {
                return;
            }
            if (nearest[middle] < Math.hypot(x - ox, y - oy) - AT) {
                return;
            }
            marks.cast[first] = true;
            marks.cast[middle] = true;
            marks.cast[last] = true;
            marks.into[middle] = true;
            if (hit[first] != hit[last]) {
                marks.corner(middle, x, y);
                int wall = through(hit[first], x, y, segments) ? hit[first]
                        : through(hit[last], x, y, segments) ? hit[last] : -1;
                if (wall >= 0) {
                    hit[middle] = wall;
                    polygon[2 * middle] = x;
                    polygon[2 * middle + 1] = y;
                }
            }
        }

        /**
         * Marks the rays in the fixed directions ({@link #direction}) that the curve the view ends on in a darkness is
         * followed along: those that got to a darkness, whether they ended in it or went on through it (the view may
         * end in it between two of them, where no ray is), and the next such ray to either side of each, between
         * which the curve begins or ends; and the fixed directions to either side of any other corner that lies in a
         * darkness, as the rays by a corner of one do, and of any crossing of a wall and a darkness in view: a curve
         * no fixed direction meets still begins and ends.
         */
        void inDarkness(Marks marks) {
            int[] ray = new int[DARKNESS_STEPS];
            boolean[] reached = new boolean[DARKNESS_STEPS];
            boolean[] beside = new boolean[DARKNESS_STEPS];
            for (int step = 0; step < DARKNESS_STEPS; step++) {
                ray[step] = at(direction(step));
                reached[step] = ray[step] >= 0 && met[ray[step]];
            }
            for (int i = 0; i < count; i++) {
                if ((marks.own[i] && hit[i] < 0) || marks.into[i]) {
                    int step = Math.floorMod((int) Math.floor(angles[i] / DARKNESS_STEP) + DARKNESS_STEPS / 2,
                            DARKNESS_STEPS);
                    beside[step] = true;
                    beside[(step + 1) % DARKNESS_STEPS] = true;
                }
            }
            for (int step = 0; step < DARKNESS_STEPS; step++) {
                if (ray[step] >= 0 && (reached[step] || beside[step] || reached[(step + 1) % DARKNESS_STEPS]
                        || reached[(step + DARKNESS_STEPS - 1) % DARKNESS_STEPS])) {
                    marks.cast[ray[step]] = true;
                    marks.along[ray[step]] = !marks.own[ray[step]] && !marks.at[ray[step]] && hit[ray[step]] >= 0;
                    marks.own[ray[step]] = true;
                }
            }
        }

        /**
         * Whether the polygon of corners (in angle order from the first fixed direction, as {@link #turns} gives it)
         * reaches no further in the direction of any ray than the rays within {@code beside} of that direction got:
         * the view is never larger than what the rays found, whichever corners were made of them. A hair's width
         * for a view among walls, where the rays to either side of an end of a wall tell how far the view goes
         * past it; the step of the fixed directions where a darkness is near, whose curve is followed that closely.
         */
        boolean holds(double[] corners, double beside) {
            int points = corners.length / 2;
            for (int c = 0; c < points; c++) {
                int next = (c + 1) % points;
                double ax = corners[2 * c] - ox;
                double ay = corners[2 * c + 1] - oy;
                double bx = corners[2 * next] - ox;
                double by = corners[2 * next + 1] - oy;
                double sx = bx - ax;
                double sy = by - ay;
                double turn = ax * by - ay * bx;
                double lengths = Math.hypot(ax, ay) * Math.hypot(bx, by);
                if (Math.abs(turn) <= 2 * EPSILON * lengths) {
                    if (ax * bx + ay * by < 0) {
                        return false; // straight across the origin: no outline round it
                    }
                    continue; // along a line of sight: the corners at its ends are in the edges to either side
                }
                if (turn < 0) {
                    return false; // back the way it came, or more than half a turn on: the origin is not within
                }
                int from = firstFrom(Math.atan2(ay, ax));
                int to = firstFrom(Math.atan2(by, bx));
                // The edge that closes the polygon goes on past the last ray to the first
                int rays = to >= from ? to - from : count - from + to;
                for (int step = 0; step < rays; step++) {
                    int i = (from + step) % count;
                    double across = dx[i] * sy - dy[i] * sx;
                    if (across == 0) {
                        continue;
                    }
                    double t = (ax * sy - ay * sx) / across;
                    if (t > nearest[i] + BEYOND_A_RAY + 1e-6 * t && t > reached(i, beside) + BEYOND_A_RAY + 1e-6 * t) {
                        return false;
                    }
                }
            }
            return points == 0 || points >= 3;
        }

        /** How far the rays within {@code beside} of a ray's direction got at most, the nearest {@value #BESIDE_MOST}. */
        private double reached(int ray, double beside) {
            double most = nearest[ray];
            for (int step = 1; step <= BESIDE_MOST; step++) {
                int i = (ray + step) % count;
                double gap = angles[i] - angles[ray];
                if ((gap < 0 ? gap + 2 * Math.PI : gap) > beside) {
                    break;
                }
                most = Math.max(most, nearest[i]);
            }
            for (int step = 1; step <= BESIDE_MOST; step++) {
                int i = (ray - step + count) % count;
                double gap = angles[ray] - angles[i];
                if ((gap < 0 ? gap + 2 * Math.PI : gap) > beside) {
                    break;
                }
                most = Math.max(most, nearest[i]);
            }
            return most;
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

    /**
     * The angle a ray is cast at, within one turn: from -pi (inclusive) to pi (exclusive), and the very number it was
     * when it lies there already. The way round the view begins at -pi: the ray a hair beyond an end of a wall
     * straight left of the origin comes after that end's own, not last of all, and the corners are found in the order
     * the view has them.
     */
    private static double inTurn(double angle) {
        return angle >= Math.PI ? angle - 2 * Math.PI : angle < -Math.PI ? angle + 2 * Math.PI : angle;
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
     * sides for an origin inside it. {@code from[0]} is set to how far along the ray the darkness begins: infinity
     * when the ray misses it.
     */
    private static double darknessStop(double ox, double oy, double dx, double dy, Darkness area,
                                       boolean originInside, int[] entered, double[] from) {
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
        }
        // A ray that only touches the darkness, as every ray from a spot on its edge does, does not get into it
        from[0] = leave - enter > AT ? enter : Double.POSITIVE_INFINITY;
        if (enter == Double.POSITIVE_INFINITY) {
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
