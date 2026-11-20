package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * Deletes a token. {@code undoId} (optional, made by the client) keeps what is deleted for a while, so the one who
 * deleted it can put it back with {@link RestoreCommand}; deletions sent with the same id are put back together.
 */
public record RemoveTokenCommand(UUID tokenId, UUID undoId) {
    public RemoveTokenCommand(UUID tokenId) {
        this(tokenId, null);
    }
}
