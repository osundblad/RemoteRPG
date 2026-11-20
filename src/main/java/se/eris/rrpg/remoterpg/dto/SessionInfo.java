package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.Role;

import java.util.UUID;

/**
 * Who the caller is in a campaign: their participant, the role they act in, and whether they own the campaign (see
 * AccessControl.md). {@code joinCode} is only set for the GM. {@code asPlayer}: a GM who entered as a player, and so
 * acts as one. {@code rejoinKey} is the caller's own secret for coming back as the same participant, to keep private;
 * it is only known when it was just made (creating or joining a campaign as somebody new) or the caller came back
 * with it, and null otherwise: the server keeps only its hash.
 */
public record SessionInfo(UUID sessionId, String sessionName, String joinCode, UUID participantId,
                          String displayName, Role role, String rejoinKey, boolean owner, boolean asPlayer) {
}
