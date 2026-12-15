package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * Somebody's measure with the ruler, as everybody who may see it gets it: who measures, from where to where in board
 * pixels (all null when it is taken away), whether they let go of it, and whether the players see it (a game master's
 * only when shown), and how high its ends are above the ground in squares (see {@link MeasureCommand}).
 */
public record MeasureDto(UUID participantId, Double fromX, Double fromY, Double toX, Double toY, boolean ended,
                         boolean shown, int fromElevation, int toElevation) {
}
