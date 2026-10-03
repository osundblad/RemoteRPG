package se.eris.rrpg.remoterpg.security;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.server.ResponseStatusException;

import java.security.Principal;

public final class Principals {

    private Principals() {
    }

    /** Extracts the participant from a servlet or STOMP {@link Principal}; 401 if there is none. */
    public static ParticipantPrincipal from(Principal principal) {
        if (principal instanceof Authentication auth && auth.getPrincipal() instanceof ParticipantPrincipal pp) {
            return pp;
        }
        if (principal instanceof ParticipantPrincipal pp) {
            return pp;
        }
        throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Not logged in");
    }
}
