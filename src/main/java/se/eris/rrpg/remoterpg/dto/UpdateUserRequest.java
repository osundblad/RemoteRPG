package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.UserStatus;

/**
 * Changes to a user on the admin page; a null field stays as it is. {@code shownStatus} changes nothing: it is the
 * status the page showed when {@code status} was chosen, so that a user who got another one meanwhile (blocked by
 * another admin, say) is not let in by a list that is out of date. Null leaves that unchecked.
 */
public record UpdateUserRequest(UserStatus status, Boolean admin, String displayName, UserStatus shownStatus) {
}
