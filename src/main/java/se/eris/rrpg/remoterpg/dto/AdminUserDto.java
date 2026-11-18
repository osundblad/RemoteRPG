package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.UserStatus;

import java.time.Instant;
import java.util.UUID;

/**
 * A user on the admin page (see AccessControl.md). {@code superadmin} is true for a user named in the configuration:
 * their status and admin flag do not apply, and they cannot be changed here.
 */
public record AdminUserDto(UUID id, String email, String name, UserStatus status, boolean admin, boolean superadmin,
                           Instant createdAt, Instant lastSignedInAt) {
}
