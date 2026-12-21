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
