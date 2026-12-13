package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

/**
 * How a campaign counts distances on its maps, as the ruler, the moves of tokens and the area templates show them: how
 * long a square is (a map may have a scale of its own, see {@link MapRules#scale()}), how a step along a diagonal
 * counts, and how wide a cone template is. Kept with
 * the campaign's other rules ({@link CampaignRules#distances()}). An option that is missing gets its default here, so
 * none is ever null.
 *
 * @param square    how long a square is (default {@link SquareScale#DEFAULT}, 1.5 m)
 * @param diagonals how a step along a diagonal counts (default {@link Diagonals#EACH_COUNTS_ONE})
 * @param cones     how wide a cone template is (default {@link Cones#DEGREES_53})
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record Distances(SquareScale square, Diagonals diagonals, Cones cones) {

    /** Squares of 1.5 m, a step along a diagonal counting as one square, cones as wide as they are long. */
    public static final Distances DEFAULT = new Distances(null, null, null);

    /** How a step from one square to a square beside it along a diagonal counts. */
    public enum Diagonals {
        /** As one square, as a step straight ahead does (D&D 5E, Drakar och Demoner). */
        EACH_COUNTS_ONE,
        /** As one square and two by turns, the first one (the 5-10-5 rule of D&D's 3rd edition and Pathfinder). */
        ALTERNATE,
        /** As the crow flies: the true length of the line, about 1.41 squares (games without a rule for it). */
        TRUE_DISTANCE
    }

    /** How wide a cone template is: its angle at the tip. */
    public enum Cones {
        /** A narrow beam, 15°. */
        DEGREES_15,
        /** 30°. */
        DEGREES_30,
        /** An eighth of a circle, 45°. */
        DEGREES_45,
        /** As wide as it is long (D&amp;D 5E): about 53°. */
        DEGREES_53,
        /** 60°, a sixth of a circle. */
        DEGREES_60,
        /** A quarter of a circle (D&amp;D 3.5, Pathfinder). */
        DEGREES_90
    }

    public Distances {
        square = square == null ? SquareScale.DEFAULT : square;
        diagonals = diagonals == null ? Diagonals.EACH_COUNTS_ONE : diagonals;
        cones = cones == null ? Cones.DEGREES_53 : cones;
    }
}
