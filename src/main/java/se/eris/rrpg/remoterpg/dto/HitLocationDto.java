package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.HitLocation;

import java.util.UUID;

/**
 * A hit location of one of the campaign's tables: the rolls {@code rollFrom..rollTo} (both included) of the table's
 * die hit it, and {@code box} is where it sits in the table's figure of a body (null: not placed). When the list is
 * saved, a location without an id is a new one. {@code number} identifies the location in files, unique in the
 * table; a location keeps its number, and a new one gets the number asked for, or the next free one when null.
 */
public record HitLocationDto(UUID id, String name, int rollFrom, int rollTo, Box box, Integer number) {

    /** A box in the figure's grid: the top left corner and the size, in cells, snapped to half cells. */
    public record Box(double x, double y, double w, double h) {

        public double[] toArray() {
            return new double[] {x, y, w, h};
        }

        public static Box of(double[] box) {
            return box == null ? null : new Box(box[0], box[1], box[2], box[3]);
        }

        /** Whether each value is a whole number of half cells. */
        public boolean onHalfCells() {
            return half(x) && half(y) && half(w) && half(h);
        }

        private static boolean half(double value) {
            return Double.isFinite(value) && value * 2 == Math.rint(value * 2);
        }

        public boolean overlaps(Box other) {
            return x < other.x + other.w && other.x < x + w && y < other.y + other.h && other.y < y + h;
        }
    }

    public HitLocationDto(UUID id, String name, int rollFrom, int rollTo, Box box) {
        this(id, name, rollFrom, rollTo, box, null);
    }

    public HitLocationDto(UUID id, String name, int rollFrom, int rollTo) {
        this(id, name, rollFrom, rollTo, null, null);
    }

    public static HitLocationDto from(HitLocation l) {
        return new HitLocationDto(l.getId(), l.getName(), l.getRollFrom(), l.getRollTo(), Box.of(l.getBox()),
                l.getNumber());
    }

    public boolean overlaps(HitLocationDto other) {
        return box != null && other.box != null && box.overlaps(other.box);
    }
}
