package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.UUID;

/**
 * GM only: deletes a clock. {@code undoId} (optional, made by the client) keeps it for a while, so the GM who deleted
 * it can put it back with {@link RestoreCommand}.
 */
public record RemoveClockCommand(@Nullable UUID clockId, UUID undoId) implements ClockCommand {
}
