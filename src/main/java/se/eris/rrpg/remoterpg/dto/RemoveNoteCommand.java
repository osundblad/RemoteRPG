package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * GM only: removes a note from a map. {@code undoId} (optional, made by the client) keeps what is deleted for a while,
 * so the one who deleted it can put it back with {@link RestoreCommand}; deletions sent with the same id are put back
 * together.
 */
public record RemoveNoteCommand(UUID noteId, UUID undoId) {
    public RemoveNoteCommand(UUID noteId) {
        this(noteId, null);
    }
}
