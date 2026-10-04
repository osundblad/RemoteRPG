package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** Moves a note's booklet. {@code done} is false for in-flight drag updates that should not be persisted yet. */
public record MoveNoteCommand(UUID noteId, double x, double y, boolean done) {
}
