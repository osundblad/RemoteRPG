package se.eris.rrpg.remoterpg.dto;

/**
 * A measure with the ruler on a map, from where it starts to where it ends now, in board pixels; without the points
 * (all null) it is taken away. {@code ended} once the measurer let go: it then stays a while. {@code shown} asks for a
 * game master's measure to be shown to the players, which theirs are always. Either missing is false.
 * {@code fromElevation} and {@code toElevation} are how high its ends are above the ground, in squares, as the measurer
 * counted them (a PC or NPC's height, the level of a big one nearest the other end; the ground elsewhere): every viewer
 * counts the measure again, and some do not see the tokens it starts or ends on. Missing is the ground.
 */
public record MeasureCommand(Double fromX, Double fromY, Double toX, Double toY, Boolean ended, Boolean shown,
                             Integer fromElevation, Integer toElevation) {

    /** Whether the measure is taken away rather than drawn. */
    public boolean cleared() {
        return fromX == null && fromY == null && toX == null && toY == null;
    }

    /** Whether the measurer let go of it. */
    public boolean isEnded() {
        return Boolean.TRUE.equals(ended);
    }

    /** Whether a game master asks for it to be shown to the players. */
    public boolean isShown() {
        return Boolean.TRUE.equals(shown);
    }
}
