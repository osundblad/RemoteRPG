package se.eris.rrpg.remoterpg.security;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.domain.Role;

import java.io.Serializable;
import java.security.Principal;
import java.util.UUID;

/**
 * The authenticated identity: one participant of exactly one game session, and the role they act in. A GM who
 * entered the campaign as a player ({@code asPlayer}) acts as a player (see AccessControl.md).
 */
public record ParticipantPrincipal(UUID participantId, UUID sessionId, Role role, boolean asPlayer)
        implements Principal, Serializable {

    /** A login in the participant's own role. */
    public ParticipantPrincipal(UUID participantId, UUID sessionId, Role role) {
        this(participantId, sessionId, role, false);
    }

    @Override
    public @NonNull String getName() {
        return participantId.toString();
    }

    public boolean isGm() {
        return role == Role.GM;
    }
}
