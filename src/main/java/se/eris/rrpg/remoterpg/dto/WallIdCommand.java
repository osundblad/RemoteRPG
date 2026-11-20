package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * A wall to open, close, reveal or remove; when removing, {@code undoId} (optional, made by the client) keeps what is
 * deleted for a while, so the one who deleted it can put it back with {@link RestoreCommand}; deletions sent with the
 * same id are put back together.
 */
public record WallIdCommand(UUID wallId, UUID undoId) {
    public WallIdCommand(UUID wallId) {
        this(wallId, null);
    }
}
