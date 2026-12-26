package se.eris.rrpg.remoterpg.fog;

import org.jspecify.annotations.Nullable;

import java.util.Arrays;

/**
 * A polygon that many points are asked about: its sides are kept by the bands across the board that they pass, so that a
 * point is tried only against those near its own height. It tells the same as {@link Polygon#contains}, to the bit. The
 * bands are made when the first point is asked about, as many polygons never are. For one thread.
 */
final class BandedOutline {

    /** How many corners there are to a band at the least, about. */
    private static final int CORNERS = 4;
    private static final int MOST_BANDS = 256;
    /**
     * How many sides the bands hold together at most, for each corner. A side is in every band it passes, and those of
     * a star pass most of them: such a polygon gets fewer bands, as they would take far more than it does itself.
     */
    private static final int MOST_HELD = 4;

    private final double[] polygon;
    private @Nullable Bands bands;

    BandedOutline(double[] polygon) {
        this.polygon = polygon;
    }

    /** Whether the point is inside the polygon, as {@link Polygon#contains} says. */
    boolean contains(double x, double y) {
        if (bands == null) {
            bands = new Bands(polygon);
        }
        return bands.contains(x, y);
    }

    /** How many sides the bands hold together, a side in several counted for each; 0 before they are made. */
    int held() {
        return bands == null ? 0 : bands.sides.length;
    }

    private static final class Bands {

        private final double[] polygon;
        private final double top;
        private final double bottom;
        private final int count;
        private final double perPixel;
        /** Where the sides of each band start in {@code sides}, and where those of the last end. */
        private final int[] starts;
        /** The sides, each by the corner it starts at, band after band. */
        private final int[] sides;

        Bands(double[] polygon) {
            this.polygon = polygon;
            int corners = polygon.length / 2;
            double least = Double.POSITIVE_INFINITY;
            double most = Double.NEGATIVE_INFINITY;
            double climbed = 0;
            for (int i = 0; i < corners; i++) {
                double y = polygon[2 * i + 1];
                least = Math.min(least, y);
                most = Math.max(most, y);
                climbed += Math.abs(polygon[2 * after(i) + 1] - y);
            }
            top = least;
            bottom = most;
            // A side is in one band, and in one more for each it goes on into: as many in all as the sides climb.
            double turns = most > least ? climbed / (most - least) : 0;
            int fitting = turns > 0 ? (int) Math.min(MOST_BANDS, (MOST_HELD - 1) * corners / turns) : 1;
            count = Math.clamp(Math.min(corners / CORNERS, fitting), 1, MOST_BANDS);
            perPixel = most > least ? count / (most - least) : 0;
            starts = new int[count + 1];
            for (int i = 0; i < corners; i++) {
                for (int band = firstOf(i); band <= lastOf(i); band++) {
                    starts[band + 1]++;
                }
            }
            Arrays.parallelPrefix(starts, Integer::sum);
            sides = new int[starts[count]];
            int[] next = starts.clone();
            for (int i = 0; i < corners; i++) {
                for (int band = firstOf(i); band <= lastOf(i); band++) {
                    sides[next[band]++] = i;
                }
            }
        }

        /** The band a height is in: never a lower one for a greater height, so a side's bands hold all it passes. */
        private int band(double y) {
            return Math.clamp((int) ((y - top) * perPixel), 0, count - 1);
        }

        private int firstOf(int side) {
            return band(Math.min(polygon[2 * side + 1], polygon[2 * after(side) + 1]));
        }

        private int lastOf(int side) {
            return band(Math.max(polygon[2 * side + 1], polygon[2 * after(side) + 1]));
        }

        private int after(int corner) {
            return 2 * corner + 2 < polygon.length ? corner + 1 : 0;
        }

        boolean contains(double x, double y) {
            if (!(y >= top && y <= bottom)) {
                return false;
            }
            boolean inside = false;
            int band = band(y);
            for (int at = starts[band]; at < starts[band + 1]; at++) {
                int j = sides[at];
                int i = after(j);
                if (Polygon.crosses(polygon, i, j, y) && x < Polygon.crossingX(polygon, i, j, y)) {
                    inside = !inside;
                }
            }
            return inside;
        }
    }
}
