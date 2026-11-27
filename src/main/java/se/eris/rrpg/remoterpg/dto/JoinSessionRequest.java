package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * {@code rejoinKey} is optional. When it belongs to a participant of the session, the caller becomes that
 * participant again (and may give a new display name); otherwise a new player is created. {@code displayName} is a
 * guest's name: a signed-in user is not asked for one, their display name is used.
 */
public record JoinSessionRequest(@NotBlank @Size(max = JoinSessionRequest.MAX_JOIN_CODE) String joinCode,
                                 @Size(max = 100) String displayName,
                                 @Size(max = 100) String rejoinKey) {

    /** The longest join code that may be sent; any longer is no campaign's. */
    public static final int MAX_JOIN_CODE = 16;
}
