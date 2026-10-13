package se.eris.rrpg.remoterpg.fog;

import java.nio.ByteBuffer;
import java.util.List;

/**
 * The exact fields of vision of the PCs, for drawing a sharp edge where the view ends. Encoded as big-endian
 * 32-bit floats: for each PC its x, y, radius and point count, followed by that many x, y pairs of its polygon.
 * The circle of the radius still cuts off the polygon.
 */
public final class Sights {

    /** One PC's view: its position, how far it sees, and the polygon from {@link Visibility#sight}. */
    public record View(double x, double y, double radius, double[] polygon) {
    }

    private Sights() {
    }

    public static byte[] encode(List<View> views) {
        int floats = 0;
        for (View view : views) {
            floats += 4 + view.polygon().length;
        }
        ByteBuffer buffer = ByteBuffer.allocate(floats * Float.BYTES);
        for (View view : views) {
            buffer.putFloat((float) view.x()).putFloat((float) view.y()).putFloat((float) view.radius())
                    .putFloat(view.polygon().length / 2f);
            for (double value : view.polygon()) {
                buffer.putFloat((float) value);
            }
        }
        return buffer.array();
    }
}
