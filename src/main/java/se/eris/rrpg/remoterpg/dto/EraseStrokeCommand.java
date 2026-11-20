package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * Erases a drawing. {@code undoId} (optional, made by the client) keeps what is deleted for a while, so the one who
 * deleted it can put it back with {@link RestoreCommand}; deletions sent with the same id are put back together.
 */
public record EraseStrokeCommand(UUID strokeId, UUID undoId) {
    public EraseStrokeCommand(UUID strokeId) {
        this(strokeId, null);
    }
}
