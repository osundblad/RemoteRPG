package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.UserStatus;

/** Changes to a user on the admin page; a null field stays as it is. */
public record UpdateUserRequest(UserStatus status, Boolean admin, String displayName) {
}
