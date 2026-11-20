package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * GM only: erase the stretch of a wall around (x, y), between the nearest crossings with other walls.
 * {@code undoId} (optional, made by the client) keeps what is deleted for a while, so the one who deleted it can put it
 * back with {@link RestoreCommand}; deletions sent with the same id are put back together.
 */
public record EraseWallPieceCommand(UUID wallId, double x, double y, UUID undoId) {
    public EraseWallPieceCommand(UUID wallId, double x, double y) {
        this(wallId, x, y, null);
    }
}
