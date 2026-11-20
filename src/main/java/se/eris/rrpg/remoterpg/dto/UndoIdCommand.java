package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * The body of the commands that clear drawings: {@code undoId} (optional, made by the client) keeps what is cleared for
 * a while, so the one who cleared it can put it back with {@link RestoreCommand}.
 */
public record UndoIdCommand(UUID undoId) {
}
