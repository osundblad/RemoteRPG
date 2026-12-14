package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** Takes back the move of the in-game time with this {@link TimeMovedDto#undoId()}. */
public record TimeUndoRequest(UUID undoId) {
}
