package se.eris.rrpg.remoterpg.dto;

/**
 * A measure with the ruler on a map, from where it starts to where it ends now, in board pixels; without the points
 * (all null) it is taken away. {@code ended} once the measurer let go: it then stays a while. {@code shown} asks for a
 * game master's measure to be shown to the players, which theirs are always. Either missing is false.
 */
public record MeasureCommand(Double fromX, Double fromY, Double toX, Double toY, Boolean ended, Boolean shown) {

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
