package se.eris.rrpg.remoterpg.fog;

import org.jspecify.annotations.NonNull;

import java.util.Arrays;

/**
 * Cuts a view short at what is known along each line of sight: a polygon sent to the players must not tell the shape of
 * what they do not see. The view of a PC into a dark hall ends at the last lit spot in each direction; the light of a lamp
 * at the last spot they have explored.
 */
public final class Reach {

    /** Angle between the directions looked in: between two corners of the view its edge is followed this closely. */
    private static final double STEP = Math.toRadians(0.5);
    /**
     * How far beyond the last known spot the view goes on, in {@link FogGrid#BASE_CELL base cells} (world pixels,
     * whatever the size of the cells), for what is drawn in it to fade out before it ends.
     */
    static final double BEYOND = 2.5;

    private Reach() {
    }

    /**
     * The polygon (corners in angle order round ({@code ox}, {@code oy}), as {@link Visibility#sight} gives it) cut in every
     * direction {@value #BEYOND} base cells beyond the last cell of {@code known} within {@code radius}; empty when none is known at all. Its
     * edges stay where they were, so it never reaches past them.
     */
    public static double @NonNull [] cut(double[] polygon, double ox, double oy, double radius, FogGrid known) {
        int corners = polygon.length / 2;
        double[] points = new double[2 * corners + 2 * ((int) Math.ceil(2 * Math.PI / STEP) + corners)];
        int n = 0;
        boolean any = false;
        for (int i = 0; i < corners; i++) {
            double x1 = polygon[2 * i];
            double y1 = polygon[2 * i + 1];
            int j = (i + 1) % corners;
            double x2 = polygon[2 * j];
            double y2 = polygon[2 * j + 1];
            double turn = Math.atan2((x1 - ox) * (y2 - oy) - (y1 - oy) * (x2 - ox),
                    (x1 - ox) * (x2 - ox) + (y1 - oy) * (y2 - oy));
            int pieces = Math.max(1, (int) Math.ceil(Math.abs(turn) / STEP));
            if (n + 2 * pieces > points.length) {
                points = Arrays.copyOf(points, 2 * (n + 2 * pieces));
            }
            for (int piece = 0; piece < pieces; piece++) {
                double t = (double) piece / pieces;
                double dx = x1 + (x2 - x1) * t - ox;
                double dy = y1 + (y2 - y1) * t - oy;
                double distance = Math.hypot(dx, dy);
                double reach = distance == 0 ? 0 : reach(ox, oy, dx / distance, dy / distance, Math.min(distance, radius), known);
                any |= reach > 0;
                points[n++] = distance == 0 ? ox : ox + dx / distance * reach;
                points[n++] = distance == 0 ? oy : oy + dy / distance * reach;
            }
        }
        return any ? Arrays.copyOf(points, n) : new double[0];
    }

    /** How far along the ray, at most {@code most}, the last known cell is, and {@link #BEYOND} it; 0 when none is. */
    private static double reach(double ox, double oy, double dx, double dy, double most, FogGrid known) {
        double step = known.cell() / 2.0;
        // The end itself is in view but may fall in the cell behind a wall: look from just before it.
        for (double at = most - step / 2; at > -step; at -= step) {
            double t = Math.max(at, 0);
            if (known.at(ox + dx * t, oy + dy * t)) {
                return Math.min(most, t + BEYOND * FogGrid.BASE_CELL);
            }
        }
        return 0;
    }
}
