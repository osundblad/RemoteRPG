package se.eris.rrpg.remoterpg.dto;

import java.time.Instant;
import java.util.UUID;

/**
 * A deleted campaign in the trash, for the home page of whoever may delete it: their place in it, when it was deleted
 * and when it goes for good. {@code byAdmin}: an admin of the server deleted it, so only an admin restores it or deletes
 * it for good. {@code others}: whether anybody else is in it.
 */
public record TrashedCampaign(UUID participantId, String name, Instant trashedAt, Instant goneAt, boolean byAdmin,
                              boolean others) {
}
