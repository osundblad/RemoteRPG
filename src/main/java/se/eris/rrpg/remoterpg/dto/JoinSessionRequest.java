package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * {@code rejoinKey} is optional. When it belongs to a participant of the session, the caller becomes that
 * participant again (and may give a new display name); otherwise a new player is created.
 */
public record JoinSessionRequest(@NotBlank @Size(max = 16) String joinCode,
                                 @NotBlank @Size(max = 50) String displayName,
                                 @Size(max = 100) String rejoinKey) {
}
