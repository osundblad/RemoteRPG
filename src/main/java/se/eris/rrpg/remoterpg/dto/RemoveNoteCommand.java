package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** GM only: removes a note from a map. */
public record RemoveNoteCommand(UUID noteId) {
}
