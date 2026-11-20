package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** Puts back what was deleted with {@code undoId}, by the one who deleted it, while it is still kept. */
public record RestoreCommand(UUID undoId) {
}
