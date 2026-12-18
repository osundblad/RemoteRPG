package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.NonNull;

import java.util.UUID;

/**
 * Somebody's area template, as everybody who may see it gets it: whose it is, its shape (null when it is taken away,
 * and then all the rest null too), where it starts and the footprint it starts from, the point it points or reaches
 * toward, its size in squares, whether its placer let go of it, and whether the players see it (a game master's only
 * when shown). See {@link TemplateCommand}. {@code clearedBy} is the game master who took away another's template,
 * so that its placer's browser lets go of it too; null when the placer took it away themselves. {@code originElevation}
 * and {@code towardElevation} are how high its ends are above the ground, in squares (0 when it is taken away).
 */
public record TemplateDto(UUID participantId, TemplateShape shape, Double originX, Double originY, Integer originSize,
                          UUID originTokenId, Double towardX, Double towardY, Double size, boolean ended,
                          boolean shown, UUID clearedBy, int originElevation, int towardElevation) {

    /**
     * A participant's template taken away, by them or by a game master ({@code clearedBy}); the players hear of it when
     * they saw it.
     */
    public static @NonNull TemplateDto cleared(UUID participantId, boolean shown, UUID clearedBy) {
        return new TemplateDto(participantId, null, null, null, null, null, null, null, null, true, shown, clearedBy,
                0, 0);
    }
}
