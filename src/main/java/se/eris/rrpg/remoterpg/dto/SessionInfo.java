package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.Role;

import java.util.UUID;

/** Describes the logged-in participant. {@code joinCode} is only set for the GM. */
public record SessionInfo(UUID sessionId, String sessionName, String joinCode, UUID participantId,
                          String displayName, Role role) {
}
