package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.UserStatus;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * A user on the admin page (see AccessControl.md). {@code superadmin} is true for a user named in the configuration:
 * their status and admin flag do not apply, and they cannot be changed here. {@code email} is null for someone who
 * signs in only with Telegram; {@code methods} are the ways they sign in (GOOGLE, DISCORD, TELEGRAM).
 */
public record AdminUserDto(UUID id, String email, String name, UserStatus status, boolean admin, boolean superadmin,
                           Instant createdAt, Instant lastSignedInAt, List<String> methods) {
}
