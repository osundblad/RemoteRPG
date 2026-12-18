package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.util.Arrays;
import java.util.List;

/**
 * Flat lists of points, x0, y0, x1, y1, ... in map pixels, as drawings and floors keep them: stored as text, sent as
 * plain numbers, and written to an archive as boxed ones.
 */
public final class Points {

    private Points() {
    }

    /** The points as stored, "x0,y0,x1,y1,...", read without boxing each number; none for null or empty text. */
    public static double[] parse(@Nullable String stored) {
        if (stored == null || stored.isEmpty()) {
            return new double[0];
        }
        int count = 1;
        for (int i = 0; i < stored.length(); i++) {
            if (stored.charAt(i) == ',') {
                count++;
            }
        }
        double[] points = new double[count];
        int start = 0;
        for (int n = 0; n < count; n++) {
            int end = stored.indexOf(',', start);
            if (end < 0) {
                end = stored.length();
            }
            points[n] = Double.parseDouble(stored.substring(start, end));
            start = end + 1;
        }
        return points;
    }

    /** The points as boxed numbers, for an archive or a command. */
    public static @NonNull List<Double> boxed(double[] points) {
        return Arrays.stream(points).boxed().toList();
    }
}
