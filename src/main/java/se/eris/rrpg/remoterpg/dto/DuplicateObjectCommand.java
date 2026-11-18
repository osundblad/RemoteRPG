package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** GM only: places a copy of an object on the same map, one square right of and below it, hidden from the players. */
public record DuplicateObjectCommand(UUID objectId) {
}
