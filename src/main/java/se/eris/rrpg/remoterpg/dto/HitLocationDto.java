package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.domain.HitLocation;
import se.eris.rrpg.remoterpg.domain.RollRange;

import java.util.List;
import java.util.UUID;

/**
 * A hit location of one of the campaign's tables: {@code rolls} is the range of each of the table's hit rolls that hits
 * it, in the table's order (null where a roll never hits it), and {@code box} is where it sits in the table's figure
 * of a body (null: not placed). When the list is saved, a location without an id is a new one. {@code number}
 * identifies the location in files, unique in the table; a location keeps its number, and a new one gets the number
 * asked for, or the next free one when null.
 */
public record HitLocationDto(UUID id, String name, List<RollRange> rolls, Box box, Integer number) {

    /**
     * A box in the figure's grid: the top left corner and the size, in cells, snapped to half cells. The hit locations
     * and their tables keep their boxes as they are sent.
     */
    public record Box(double x, double y, double w, double h) {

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

    public HitLocationDto(UUID id, String name, List<RollRange> rolls, Box box) {
        this(id, name, rolls, box, null);
    }

    public static @NonNull HitLocationDto from(HitLocation l) {
        return new HitLocationDto(l.getId(), l.getName(), l.getRolls(), l.getBox(), l.getNumber());
    }

    public boolean overlaps(HitLocationDto other) {
        return box != null && other.box != null && box.overlaps(other.box);
    }
}
