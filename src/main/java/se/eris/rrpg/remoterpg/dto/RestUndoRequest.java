package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** Takes back the rest with this {@link RestDto#undoId()}. */
public record RestUndoRequest(UUID undoId) {
}
