package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * GM only: places a copy of an object on the same map, one square right of and below it, hidden from the players. The
 * client may choose the copy's id ({@code copyId}), so it can select the copies at once; null lets the server choose.
 */
public record DuplicateObjectCommand(UUID objectId, UUID copyId) {
}
