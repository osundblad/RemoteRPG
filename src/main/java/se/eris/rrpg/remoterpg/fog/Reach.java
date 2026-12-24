package se.eris.rrpg.remoterpg.fog;

import org.jspecify.annotations.NonNull;

import java.util.Arrays;
import java.util.List;

/**
 * Cuts a view short at what is known along each line of sight: a polygon sent to the players must not tell the shape of
 * what they do not see. The view of a PC into a dark hall ends at the last lit spot in each direction; the light of a lamp
 * at the last spot they have explored.
 * <p>
 * What is cut is made of the known cells alone wherever they stop short of the view's own edge: it is looked for in
 * fixed directions, the same from every spot, at fixed distances. A corner of the view is kept only where the known
 * cells reach it and the outline turns there; of a corner in the dark, not even its direction is told. Where the view
 * ends on a wall the known cells reach, the point there is worked out from that wall as it is drawn, not from the
 * corners of the view to either side of it, which may lie in the dark: their last bits would tell of what made them.
 */
public final class Reach {

    /** Angle between the directions looked in: between two corners of the view its edge is followed this closely. */
    private static final double STEP = Math.toRadians(0.5);
    /** How many such directions there are all the way round. */
    private static final int STEPS = 720;
    /**
     * How far beyond the last known spot the view goes on, in {@link FogGrid#BASE_CELL base cells} (world pixels,
     * whatever the size of the cells), for what is drawn in it to fade out before it ends. An edge of the view no
     * further beyond a known cell than this is known with it.
     */
    static final double BEYOND = 2.5;
    /** How far apart (as an angle) two corners of a view are that lie on one line of sight, as the two by an end of a wall. */
    private static final double BESIDE = 2 * Visibility.EPSILON;
    /** How much further than the radius (board pixels) a corner on its circle may be worked out to lie. */
    private static final double ON_THE_CIRCLE = 1e-6;
    /** How far (board pixels) a corner may lie off the line between the corners to either side of it and be no turn. */
    private static final double NO_TURN = 1e-4;
    /** How far (board pixels) off an edge of the view a spot on a wall may be worked out to lie when that edge runs along it. */
    private static final double ON_THE_EDGE = 1e-3;
    /** How much wider (as an angle) a stretch of wall counts as to either side: a direction at its very end is on it. */
    private static final double AT_ITS_END = 1e-9;
    /** The fixed directions, as unit vectors: so many times {@link #STEP}, from straight left round. */
    private static final double[] COS = new double[STEPS];
    private static final double[] SIN = new double[STEPS];

    static {
        for (int step = 0; step < STEPS; step++) {
            COS[step] = Math.cos((step - STEPS / 2) * STEP);
            SIN[step] = Math.sin((step - STEPS / 2) * STEP);
        }
    }

    private Reach() {
    }

    /**
     * A stretch of a wall in view, as {@link Visibility.Glimpse} with the wall itself: from {@code from} to
     * {@code to} along it, 0 at its first end and 1 at its second.
     */
    public record Face(Segment wall, double from, double to) {
    }

    /**
     * The polygon (corners in angle order round ({@code ox}, {@code oy}), as {@link Visibility#sight} gives it) cut in
     * every direction {@value #BEYOND} base cells beyond the last cell of {@code known} within {@code radius}; empty
     * when none is known at all. It has a point in each of the fixed directions, {@link #STEP} apart and from the
     * first of them on, and one at each corner of the polygon the known cells reach where its outline turns and no
     * such point is (with the corner next to it on the same line of sight, where the view goes on past an end of a
     * wall). It never reaches
     * past the polygon's edges in those directions, and between two of them only where a corner it does not tell of
     * lies.
     *
     * @param faces the stretches of wall in that view ({@link Visibility.Sight#faces}): where the view ends on one of
     *              them, how far it goes is that wall's own number
     */
    public static double @NonNull [] cut(double[] view, List<Face> faces, double ox, double oy, double radius,
                                         FogGrid known) {
        // A corner on a straight stretch is nothing of the shape, only of what made it: something in the dark may
        double[] polygon = turning(view);
        int corners = polygon.length / 2;
        if (corners < 3) {
            return new double[0];
        }
        // Each corner: how far it is, and whether the known cells reach it, so that it is told as it is
        double[] distance = new double[corners];
        boolean[] kept = new boolean[corners];
        for (int i = 0; i < corners; i++) {
            double dx = polygon[2 * i] - ox;
            double dy = polygon[2 * i + 1] - oy;
            distance[i] = Math.hypot(dx, dy);
            kept[i] = distance[i] > 0 && distance[i] <= radius + ON_THE_CIRCLE
                    && reach(ox, oy, dx / distance[i], dy / distance[i], distance[i], known) >= distance[i];
        }
        // The corner each one is told by: itself, or the one next to it on a line of sight the known cells reach the
        // corner of, where the view goes on past an end of a wall
        int[] line = new int[corners];
        for (int i = 0; i < corners; i++) {
            int before = (i + corners - 1) % corners;
            int after = (i + 1) % corners;
            line[i] = kept[i] ? i : kept[before] && beside(polygon, ox, oy, before, i) ? before
                    : kept[after] && beside(polygon, ox, oy, i, after) ? after : i;
        }
        // In each fixed direction, how far the nearest and the furthest wall in view there is, by its own line
        double[] near = new double[STEPS];
        double[] far = new double[STEPS];
        walls(faces, ox, oy, near, far);
        double[] points = new double[2 * (corners + STEPS)];
        // Which of them are those in the fixed directions
        boolean[] fixed = new boolean[corners + STEPS];
        int n = 0;
        boolean any = false;
        // The direction of each corner, on round from the first one's; and the next fixed direction to look in
        double angle = Math.atan2(polygon[2 * line[0] + 1] - oy, polygon[2 * line[0]] - ox);
        int next = (int) Math.ceil(angle / STEP);
        int looked = 0;
        int first = 0;
        for (int i = 0; i < corners; i++) {
            int j = (i + 1) % corners;
            double x1 = polygon[2 * i] - ox;
            double y1 = polygon[2 * i + 1] - oy;
            double x2 = polygon[2 * j] - ox;
            double y2 = polygon[2 * j + 1] - oy;
            if (kept[i]) {
                points[n++] = polygon[2 * i];
                points[n++] = polygon[2 * i + 1];
                any = true;
            } else if (distance[i] > 0 && line[i] != i) {
                // That line's, to the bit
                double dx = (polygon[2 * line[i]] - ox) / distance[line[i]];
                double dy = (polygon[2 * line[i] + 1] - oy) / distance[line[i]];
                double reach = reach(ox, oy, dx, dy, Math.min(distance[i], radius), known);
                points[n++] = ox + dx * reach;
                points[n++] = oy + dy * reach;
                any |= reach > 0;
            }
            // The fixed directions before the next corner's own: which they are depends on that corner alone, not on
            // the corners gone past, so the same directions fall on an edge whatever lies elsewhere. The corner beside
            // an end of a wall has that end's direction: a hair from it, but where in the dark it lies would tell
            double own = Math.atan2(polygon[2 * line[j] + 1] - oy, polygon[2 * line[j]] - ox);
            long round = Math.round((angle + Math.atan2(x1 * y2 - y1 * x2, x1 * x2 + y1 * y2) - own) / (2 * Math.PI));
            int until = (int) Math.ceil(own / STEP) + (int) round * STEPS;
            angle = own + round * 2 * Math.PI;
            // Between an end of a wall and the corner beside it the view goes on past the end: as far as the
            // further of the two, not as far as the line between them is there
            boolean past = beside(polygon, ox, oy, i, j);
            // Along the edge to the next corner; what is left over goes with the last edge
            while (looked < STEPS && (next < until || i == corners - 1)) {
                int step = Math.floorMod(next + STEPS / 2, STEPS);
                if (step == 0) {
                    first = n;
                }
                double edge = past ? Math.max(distance[i], distance[j])
                        : along(COS[step], SIN[step], x1, y1, x2, y2, distance[i], distance[j]);
                if (onEdge(near[step], step, edge, past, x1, y1, x2, y2)) {
                    edge = near[step];
                } else if (onEdge(far[step], step, edge, past, x1, y1, x2, y2)) {
                    edge = far[step];
                }
                double reach = reach(ox, oy, COS[step], SIN[step], Math.min(edge, radius), known);
                fixed[n / 2] = true;
                points[n++] = ox + COS[step] * reach;
                points[n++] = oy + SIN[step] * reach;
                any |= reach > 0;
                next++;
                looked++;
            }
        }
        if (!any) {
            return new double[0];
        }
        // From the first of the fixed directions on, whichever corner the polygon began with
        double[] round = new double[n];
        int count = 0;
        for (int i = 0; i < n; i += 2) {
            int at = (first + i) % n;
            // A corner where the point of a fixed direction is, is told by that point: the view may have a corner
            // in such a direction for what lies further on in it, in the dark
            if (!fixed[at / 2] && (same(points, at, (at + n - 2) % n, fixed) || same(points, at, (at + 2) % n, fixed))) {
                continue;
            }
            // As the numbers of a view are: the last bits of a point tell how it was worked out, not where it is
            round[count++] = Visibility.whole(points[at]);
            round[count++] = Visibility.whole(points[at + 1]);
        }
        return count == n ? round : Arrays.copyOf(round, count);
    }

    /** Whether the point next to a corner is that of a fixed direction, and in the same place as the corner. */
    private static boolean same(double[] points, int corner, int next, boolean[] fixed) {
        return fixed[next / 2] && Math.abs(points[corner] - points[next]) <= NO_TURN
                && Math.abs(points[corner + 1] - points[next + 1]) <= NO_TURN;
    }

    /**
     * The polygon without the corners its outline does not turn at: those on the line from the corner kept last to
     * the next one, and between the two. Of two corners in one place one is kept.
     */
    private static double[] turning(double[] polygon) {
        int corners = polygon.length / 2;
        double[] turning = new double[polygon.length];
        int n = 0;
        for (int i = 0; i < corners; i++) {
            int before = n > 0 ? n - 2 : polygon.length - 2;
            double[] from = n > 0 ? turning : polygon;
            int after = 2 * ((i + 1) % corners);
            if (turns(from[before], from[before + 1], polygon[2 * i], polygon[2 * i + 1], polygon[after],
                    polygon[after + 1])) {
                turning[n++] = polygon[2 * i];
                turning[n++] = polygon[2 * i + 1];
            }
        }
        return n == polygon.length ? polygon : Arrays.copyOf(turning, n);
    }

    /**
     * Whether an outline turns at the corner ({@code x}, {@code y}) between two others: it lies off the line between
     * them, or not between them at all.
     */
    private static boolean turns(double beforeX, double beforeY, double x, double y, double afterX, double afterY) {
        double sx = afterX - beforeX;
        double sy = afterY - beforeY;
        double px = x - beforeX;
        double py = y - beforeY;
        double squared = sx * sx + sy * sy;
        double along = px * sx + py * sy;
        if (squared == 0 || along < 0 || along > squared) {
            return true;
        }
        double off = px * sy - py * sx;
        return off * off > NO_TURN * NO_TURN * squared;
    }

    /**
     * In each fixed direction a stretch of wall in view lies in, how far that wall is by its own line: the nearest
     * such wall in {@code near}, the furthest in {@code far} (two where one ends and the view goes on to another), not
     * a number where none is.
     */
    private static void walls(List<Face> faces, double ox, double oy, double[] near, double[] far) {
        Arrays.fill(near, Double.NaN);
        Arrays.fill(far, Double.NaN);
        for (Face face : faces) {
            Segment wall = face.wall();
            double[] a = wall.pointAt(face.from());
            double[] b = wall.pointAt(face.to());
            double ax = a[0] - ox;
            double ay = a[1] - oy;
            double bx = b[0] - ox;
            double by = b[1] - oy;
            double sweep = Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
            double from = sweep >= 0 ? Math.atan2(ay, ax) : Math.atan2(by, bx);
            double x = wall.x1() - ox;
            double y = wall.y1() - oy;
            double sx = wall.x2() - wall.x1();
            double sy = wall.y2() - wall.y1();
            int last = (int) Math.floor((from + Math.abs(sweep) + AT_ITS_END) / STEP);
            for (int direction = (int) Math.ceil((from - AT_ITS_END) / STEP); direction <= last; direction++) {
                int step = Math.floorMod(direction + STEPS / 2, STEPS);
                double t = (x * sy - y * sx) / (COS[step] * sy - SIN[step] * sx);
                if (t > 0 && Double.isFinite(t)) {
                    near[step] = t > near[step] ? near[step] : t;
                    far[step] = t < far[step] ? far[step] : t;
                }
            }
        }
    }

    /**
     * Whether a wall {@code t} away in a fixed direction is what the edge between two corners of the view runs along
     * there: the spot on it lies on that edge's line, or, where the edge goes {@code past} an end of a wall, as far
     * away as the edge is.
     */
    private static boolean onEdge(double t, int step, double edge, boolean past, double x1, double y1, double x2,
                                  double y2) {
        double sx = x2 - x1;
        double sy = y2 - y1;
        double length = Math.hypot(sx, sy);
        if (past || length == 0) {
            return Math.abs(t - edge) <= ON_THE_EDGE;
        }
        return Math.abs((COS[step] * t - x1) * sy - (SIN[step] * t - y1) * sx) <= ON_THE_EDGE * length;
    }

    /** Whether the two corners lie on one line of sight, to within a hair. */
    private static boolean beside(double[] polygon, double ox, double oy, int a, int b) {
        double ax = polygon[2 * a] - ox;
        double ay = polygon[2 * a + 1] - oy;
        double bx = polygon[2 * b] - ox;
        double by = polygon[2 * b + 1] - oy;
        return ax * bx + ay * by > 0 && Math.abs(ax * by - ay * bx) <= BESIDE * Math.hypot(ax, ay) * Math.hypot(bx, by);
    }

    /**
     * How far along the direction (of unit length) the edge between two corners is, which are {@code d1} and
     * {@code d2} away, all seen from the origin: never further than the further of them.
     */
    private static double along(double dx, double dy, double x1, double y1, double x2, double y2, double d1,
                                double d2) {
        double sx = x2 - x1;
        double sy = y2 - y1;
        double denominator = dx * sy - dy * sx;
        if (Math.abs(denominator) < 1e-12) {
            return Math.min(d1, d2); // the edge runs along the direction
        }
        return Math.clamp((x1 * sy - y1 * sx) / denominator, 0, Math.max(d1, d2));
    }

    /**
     * How far along the ray, at most {@code most}, the last known cell is, and {@link #BEYOND} it; 0 when none is.
     * The spots looked at are the same whatever {@code most} is, so many half cells from the origin: only how many of
     * them there are depends on where the view ends.
     */
    private static double reach(double ox, double oy, double dx, double dy, double most, FogGrid known) {
        double step = known.cell() / 2.0;
        // The end itself is in view but may fall in the cell behind a wall: look from just before it.
        for (int at = Math.max(0, (int) Math.floor((most - step / 2) / step)); at >= 0; at--) {
            double t = at * step;
            if (known.at(ox + dx * t, oy + dy * t)) {
                return Math.min(most, t + BEYOND * FogGrid.BASE_CELL);
            }
        }
        return 0;
    }
}
