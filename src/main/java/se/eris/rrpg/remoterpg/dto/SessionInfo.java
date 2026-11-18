package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.Role;

import java.util.UUID;

/**
 * Describes the logged-in participant. {@code joinCode} is only set for the GM. {@code rejoinKey} is the caller's
 * own secret for coming back as the same participant; keep it private.
 */
/**
 * Who the caller is in a campaign: their participant, the role they act in, and whether they own the campaign (see
 * AccessControl.md). {@code asPlayer}: a GM who entered as a player, and so acts as one.
 */
public record SessionInfo(UUID sessionId, String sessionName, String joinCode, UUID participantId,
                          String displayName, Role role, String rejoinKey, boolean owner, boolean asPlayer) {
}
