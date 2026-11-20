package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * GM only: deletes an object. {@code undoId} (optional, made by the client) keeps what is deleted for a while, so the
 * one who deleted it can put it back with {@link RestoreCommand}; deletions sent with the same id are put back
 * together.
 */
public record RemoveObjectCommand(UUID objectId, UUID undoId) {
    public RemoveObjectCommand(UUID objectId) {
        this(objectId, null);
    }
}
