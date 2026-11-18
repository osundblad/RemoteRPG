package se.eris.rrpg.remoterpg.security;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.service.Users;

import java.util.Locale;

/**
 * Who owns table projects: the user signed in on this browser (by their email), if they are approved (see
 * AccessControl.md). {@link CampaignLoginFilter} makes each request the tab's campaign login, so the Google sign-in is
 * read from the HTTP session. Without the Google gate everyone is the one {@value #LOCAL} owner.
 */
@Component
public class GeneratorOwner {

    public static final String LOCAL = "local";

    private final RrpgAuthProperties auth;
    private final UserAccess users;

    public GeneratorOwner(RrpgAuthProperties auth, UserAccess users) {
        this.auth = auth;
        this.users = users;
    }

    /**
     * The owner, or null when Google sign-in is required and nobody is signed in, or their user may not own projects
     * (not approved yet, or blocked).
     */
    public String of(HttpServletRequest request) {
        String owner = approvedOwner(request);
        if (owner != null) {
            return owner;
        }
        return auth.requireGoogleLogin() ? null : LOCAL;
    }

    /**
     * The signed-in user's email, as projects have been owned by before; {@code user:} and their id for someone who
     * signs in only with Telegram and so has none. Null unless they are approved.
     */
    private String approvedOwner(HttpServletRequest request) {
        return UserAccess.signIn(request)
                .filter(token -> users.roleOf(token).map(Users.ServerRole::canHost).orElse(false))
                .flatMap(token -> users.currentUser(request))
                .map(user -> user.getEmail() != null
                        ? user.getEmail().trim().toLowerCase(Locale.ROOT)
                        : "user:" + user.getId())
                .orElse(null);
    }
}
