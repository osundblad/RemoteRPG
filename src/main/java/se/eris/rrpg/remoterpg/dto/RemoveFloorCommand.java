package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** GM only: deletes a floor; {@code undoId} (optional) keeps it for a while, as for {@link RemoveObjectCommand}. */
public record RemoveFloorCommand(UUID floorId, UUID undoId) {
}
