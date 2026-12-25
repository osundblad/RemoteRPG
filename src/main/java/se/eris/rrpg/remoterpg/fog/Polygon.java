package se.eris.rrpg.remoterpg.fog;

import org.jspecify.annotations.NonNull;

import java.util.ArrayList;
import java.util.List;

/** What the fog needs of a polygon given as a flat list of its corners, x0, y0, x1, y1, ... */
final class Polygon {

    private Polygon() {
    }

    /** The mean of the corners, {x, y}: the center of a convex polygon, such as an object's outline. */
    static double @NonNull [] center(double[] polygon) {
        int corners = polygon.length / 2;
        double cx = 0;
        double cy = 0;
        for (int corner = 0; corner < corners; corner++) {
            cx += polygon[2 * corner] / corners;
            cy += polygon[2 * corner + 1] / corners;
        }
        return new double[]{cx, cy};
    }

    /** The side from the corner to the next one, the last corner's back to the first. */
    static @NonNull Segment edge(double[] polygon, int corner) {
        int next = (corner + 1) % (polygon.length / 2);
        return new Segment(polygon[2 * corner], polygon[2 * corner + 1], polygon[2 * next], polygon[2 * next + 1]);
    }

    /**
     * Whether the point is inside the polygon, by the even-odd rule: a line from it crosses the sides an odd number of
     * times.
     */
    static boolean contains(double[] polygon, double px, double py) {
        boolean inside = false;
        int count = polygon.length / 2;
        for (int i = 0, j = count - 1; i < count; j = i++) {
            if (crosses(polygon, i, j, py) && px < crossingX(polygon, i, j, py)) {
                inside = !inside;
            }
        }
        return inside;
    }

    /**
     * Whether the side between the corners {@code i} and {@code j} crosses the line across the board at {@code y}, a
     * corner on the line counting as on the side of the smaller y, so a line through a corner the outline goes on
     * across is crossed once.
     */
    static boolean crosses(double[] polygon, int i, int j, double y) {
        return (polygon[2 * i + 1] > y) != (polygon[2 * j + 1] > y);
    }

    /** The x where the side between the corners {@code i} and {@code j} crosses the line at {@code y}, if it does. */
    static double crossingX(double[] polygon, int i, int j, double y) {
        double xi = polygon[2 * i];
        double yi = polygon[2 * i + 1];
        double xj = polygon[2 * j];
        double yj = polygon[2 * j + 1];
        return (xj - xi) * (y - yi) / (yj - yi) + xi;
    }

    /** How far apart its two corners farthest from each other are: no line runs further within it. */
    static double width(double[] polygon) {
        double widest = 0;
        for (int i = 0; i < polygon.length; i += 2) {
            for (int j = i + 2; j < polygon.length; j += 2) {
                double dx = polygon[i] - polygon[j];
                double dy = polygon[i + 1] - polygon[j + 1];
                widest = Math.max(widest, dx * dx + dy * dy);
            }
        }
        return Math.sqrt(widest);
    }

    /** Every side, in the order of the corners they start at (see {@link #edge}). */
    static List<Segment> edges(double[] polygon) {
        int corners = polygon.length / 2;
        List<Segment> edges = new ArrayList<>(corners);
        for (int corner = 0; corner < corners; corner++) {
            edges.add(edge(polygon, corner));
        }
        return edges;
    }
}
