package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;

import java.util.UUID;

/**
 * {@code width} and {@code height} are the natural size of the map image in pixels, which is the board size. With an
 * {@code undoId} (optional), the picture it replaces is kept for the GM to put back.
 */
public record SetMapRequest(@NotNull UUID imageId, @Positive int width, @Positive int height, UUID undoId) {
}
