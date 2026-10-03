package se.eris.rrpg.remoterpg.security;

import se.eris.rrpg.remoterpg.domain.Role;

import java.io.Serializable;
import java.security.Principal;
import java.util.UUID;

/** The authenticated identity: one participant of exactly one game session. */
public record ParticipantPrincipal(UUID participantId, UUID sessionId, Role role) implements Principal, Serializable {

    @Override
    public String getName() {
        return participantId.toString();
    }

    public boolean isGm() {
        return role == Role.GM;
    }
}
