package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** Sets a character's current HP at a hit location, or its Total HP when {@code locationId} is null. */
public record SetCurrentHpRequest(UUID locationId, int current) {
}
