package se.eris.rrpg.remoterpg.fog;

import java.util.List;

/** What is lit on a dark map: the polygon each lamp shines on, and the cells of them all together. */
final class Lit {

    /** A lamp and the polygon it shines on, within its radius. */
    record Shining(Lamp lamp, double[] polygon) {

        boolean reaches(double x, double y) {
            double dx = x - lamp.x();
            double dy = y - lamp.y();
            return dx * dx + dy * dy <= lamp.radius() * lamp.radius() && Visibility.contains(polygon, x, y);
        }
    }

    private final List<Shining> lamps;
    private final FogGrid cells;

    Lit(List<Shining> lamps, FogGrid cells) {
        this.lamps = lamps;
        this.cells = cells;
        lamps.forEach(s -> cells.addPolygon(s.polygon(), s.lamp().x(), s.lamp().y(), s.lamp().radius()));
    }

    FogGrid cells() {
        return cells;
    }

    /** Whether the very spot is lit, rather than the cell it is in. */
    boolean at(double x, double y) {
        return lamps.stream().anyMatch(s -> s.reaches(x, y));
    }
}
