package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * GM only: deletes a handout. {@code undoId} (optional, made by the client) keeps it for a while, so the GM who deleted
 * it can put it back with {@link RestoreCommand}.
 */
public record RemoveHandoutCommand(UUID handoutId, UUID undoId) {
}
