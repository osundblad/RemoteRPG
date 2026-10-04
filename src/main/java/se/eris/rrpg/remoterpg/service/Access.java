package se.eris.rrpg.remoterpg.service;

import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.UUID;

/** Authorisation helpers shared by the services. */
final class Access {

    private Access() {
    }

    static void requireMember(ParticipantPrincipal actor, UUID sessionId) {
        if (!actor.sessionId().equals(sessionId)) {
            throw Errors.forbidden("Not a participant of this session");
        }
    }

    static void requireGm(ParticipantPrincipal actor, UUID sessionId) {
        requireMember(actor, sessionId);
        requireGm(actor);
    }

    /** Requires a game master, without limiting the operation to that game master's current session. */
    static void requireGm(ParticipantPrincipal actor) {
        if (!actor.isGm()) {
            throw Errors.forbidden("Only the game master can do that");
        }
    }
}
