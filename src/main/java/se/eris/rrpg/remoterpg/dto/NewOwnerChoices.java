package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.Role;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * Who an admin can give a campaign to, and what they are told it changes (see AccessControl.md).
 *
 * @param owner       the display name of its owner now, or null when nobody owns it
 * @param ownerStays  whether the owner now stays in it as one of its game masters
 * @param you         the admin asking, when they are among the users; else null
 * @param users       the users it can be given to: of a campaign nobody owns the admin asking first, then those in it
 */
public record NewOwnerChoices(@Nullable String owner, boolean ownerStays, @Nullable UUID you,
                              List<Choice> users) {

    /**
     * A user the campaign can be given to. The email (null for someone without one), the ways they sign in and when they
     * first did tell them from somebody whose name looks the same.
     *
     * @param place their role in the campaign, or null when they are not in it
     */
    public record Choice(UUID id, String displayName, @Nullable String email, List<String> methods, Instant createdAt,
                         @Nullable Role place) {
    }
}
