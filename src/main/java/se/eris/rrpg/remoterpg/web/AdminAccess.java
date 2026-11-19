package se.eris.rrpg.remoterpg.web;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.security.Principal;
import java.util.UUID;

/**
 * Who may administer which campaigns on the admin page (see AccessControl.md). With the hosting gate on, the server's
 * administrators are the admins and superadmins: they may manage every campaign. Any other game master (an approved
 * user, or one who came back with a rejoin link) manages only their own campaign; importing a campaign, like creating
 * one, needs an approved user. With the gate off nobody signs in, so nobody is an administrator: each campaign's game
 * masters manage that campaign alone (anyone may create a campaign then, so a wider right would be anyone's).
 */
@Component
public class AdminAccess {

    private final RrpgAuthProperties auth;

    public AdminAccess(RrpgAuthProperties auth) {
        this.auth = auth;
    }

    /** Whether the caller may manage every campaign of the server. */
    public boolean serverAdmin(Principal principal) {
        return auth.requireGoogleLogin() && has(principal, RrpgAuthProperties.ADMIN_ROLE);
    }

    /** Whether the caller is a superadmin; without the gate nobody signs in, so nobody is one. */
    public boolean superadmin(Principal principal) {
        return auth.requireGoogleLogin() && has(principal, RrpgAuthProperties.SUPERADMIN_ROLE);
    }

    /** Whether the caller may create campaigns: anyone without the gate, else an approved user. */
    public boolean host(Principal principal) {
        return !auth.requireGoogleLogin() || has(principal, RrpgAuthProperties.HOST_ROLE);
    }

    private static boolean has(Principal principal, String role) {
        return principal instanceof Authentication authentication && authentication.getAuthorities().stream()
                .anyMatch(a -> a.getAuthority().equals("ROLE_" + role));
    }

    /**
     * Requires a server administrator, or the game master of this campaign; {@code actor} is the caller's campaign
     * login, or null when they have none (an admin signed in with Google only).
     */
    public void requireAdminOf(Principal principal, ParticipantPrincipal actor, UUID sessionId) {
        if (!serverAdmin(principal) && !(actor != null && actor.isGm() && actor.sessionId().equals(sessionId))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only an admin may manage other campaigns");
        }
    }

    /** Requires a server administrator, e.g. to give a campaign to another owner. */
    public void requireServerAdmin(Principal principal) {
        if (!serverAdmin(principal)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only an admin can do that");
        }
    }

    /**
     * Whether the caller may change the image library (upload, label, delete): a server admin; without the gate, where
     * nobody signs in, any game master (players browse it only).
     */
    public boolean libraryEditor(Principal principal) {
        return auth.requireGoogleLogin()
                ? has(principal, RrpgAuthProperties.ADMIN_ROLE)
                : has(principal, "GM") || has(principal, RrpgAuthProperties.ADMIN_ROLE);
    }

    /** Requires someone who may change the image library. */
    public void requireLibraryEditor(Principal principal) {
        if (!libraryEditor(principal)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only an admin may change the image library");
        }
    }

    /** Requires someone who may create campaigns, e.g. to import one. */
    public void requireHost(Principal principal) {
        if (!host(principal)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Only an approved user signed in with Google may do that");
        }
    }
}
