package se.eris.rrpg.remoterpg.fog;

import org.jspecify.annotations.Nullable;

import java.util.List;

/** What is lit on a dark map: the polygon each lamp shines on, and the cells of them all together. */
final class Lit {

    /** A lamp and the polygon it shines on, within its radius. */
    record Shining(Lamp lamp, double[] polygon, BandedOutline outline) {

        Shining(Lamp lamp, double[] polygon) {
            this(lamp, polygon, new BandedOutline(polygon));
        }

        boolean reaches(double x, double y) {
            double dx = x - lamp.x();
            double dy = y - lamp.y();
            return dx * dx + dy * dy <= lamp.radius() * lamp.radius() && outline.contains(x, y);
        }
    }

    private final List<Shining> lamps;
    private final FogGrid cells;
    /** The lamp the one who looks carries, null when none: it lights whatever they see within its radius. */
    private final @Nullable Lamp carried;

    Lit(List<Shining> lamps, FogGrid cells) {
        this(cells, lamps, null);
        lamps.forEach(s -> light(cells, s));
    }

    private static void light(FogGrid cells, Shining shining) {
        Lamp lamp = shining.lamp();
        if (lamp.carriedByPc()) {
            cells.addPolygon(shining.polygon(), lamp.x(), lamp.y(), lamp.radius());
        } else {
            cells.addLit(shining.polygon(), lamp.x(), lamp.y(), lamp.radius());
        }
    }

    /** This light with the lamp carried by the one who looks, standing where they do, on cells of its own. */
    Lit withCarried(Shining lamp) {
        FogGrid lit = cells.copy();
        light(lit, lamp);
        return new Lit(lit, lamps, lamp.lamp());
    }

    FogGrid cells() {
        return cells;
    }

    private Lit(FogGrid cells, List<Shining> lamps, @Nullable Lamp carried) {
        this.lamps = lamps;
        this.cells = cells;
        this.carried = carried;
    }

    /**
     * Whether the very spot, one that is looked at, is lit, rather than the cell it is in. No polygon tells it of the
     * lamp carried: nothing stands between the spot and the lamp that does not stand before the eye.
     */
    boolean at(double x, double y) {
        if (carried != null && Math.hypot(x - carried.x(), y - carried.y()) <= carried.radius()) {
            return true;
        }
        return lamps.stream().anyMatch(s -> s.reaches(x, y));
    }
}
