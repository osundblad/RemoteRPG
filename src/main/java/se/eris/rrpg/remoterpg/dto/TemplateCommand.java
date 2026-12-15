package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * An area template placed on a map, or (without a shape) taken away. Where it starts ({@code originX}, {@code originY},
 * in board pixels), the footprint of the PC or NPC it starts from ({@code originSize} squares across and
 * {@code originTokenId}; both missing for a point), the point it points or reaches toward ({@code towardX},
 * {@code towardY}) and its radius, length or side in squares ({@code size}). {@code ended} once its placer let go of
 * it: it then stays while they are on the board. {@code shown} asks for a game master's template to be shown to the
 * players, which theirs always are. Either missing is false. {@code originElevation} and {@code towardElevation}
 * are how high its start and the point it reaches toward are above the ground, in squares, as its placer counted
 * them (a PC or NPC's height; the ground elsewhere), for the viewers who do not see those tokens. Missing is the
 * ground.
 */
public record TemplateCommand(TemplateShape shape, Double originX, Double originY, Integer originSize,
                              UUID originTokenId, Double towardX, Double towardY, Double size, Boolean ended,
                              Boolean shown, Integer originElevation, Integer towardElevation) {

    /** Whether the template is taken away rather than placed. */
    public boolean cleared() {
        return shape == null;
    }

    /** Whether its placer let go of it. */
    public boolean isEnded() {
        return Boolean.TRUE.equals(ended);
    }

    /** Whether a game master asks for it to be shown to the players. */
    public boolean isShown() {
        return Boolean.TRUE.equals(shown);
    }
}
