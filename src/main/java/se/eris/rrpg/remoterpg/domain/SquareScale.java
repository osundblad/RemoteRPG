package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

/**
 * How long a square of the grid is: {@code size} {@code unit}, such as 1.5 m or 5 ft. Distances stay counted in squares
 * (vision, light) and are only shown in the unit, so a new scale changes nothing on a map. A value that is missing gets
 * its default here, so none is ever null.
 *
 * @param size how many units a square is: above 0, at most {@link #MAX_SIZE} (default 1.5)
 * @param unit what the size is counted in, such as m, ft or km, at most {@link #MAX_UNIT} characters; blank when the
 *             squares are counted without a unit (default m)
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record SquareScale(Double size, String unit) {

    /** The longest a square may be, in its unit. */
    public static final double MAX_SIZE = 100_000;
    /** The longest a unit may be. */
    public static final int MAX_UNIT = 12;
    /** A square of 1.5 metres, as in Drakar och Demoner. */
    public static final SquareScale DEFAULT = new SquareScale(null, null);

    public SquareScale {
        size = size == null ? 1.5 : size;
        unit = unit == null ? "m" : unit.strip();
    }
}
