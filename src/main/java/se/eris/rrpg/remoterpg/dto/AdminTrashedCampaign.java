package se.eris.rrpg.remoterpg.dto;

import java.time.Instant;
import java.util.UUID;

/**
 * A deleted campaign in the trash, for the admins' page: {@code owner} is the user who owns it, by their email or
 * their name marked as no email ({@code AppUser.label}), null for nobody; {@code byAdmin} whether an admin deleted it
 * rather than its owner; {@code goneAt} when it goes for good.
 */
public record AdminTrashedCampaign(UUID id, String name, String gameMaster, String owner, int participants,
                                   Instant trashedAt, Instant goneAt, boolean byAdmin) {
}
