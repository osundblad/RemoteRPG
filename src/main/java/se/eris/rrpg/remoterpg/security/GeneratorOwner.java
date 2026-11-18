package se.eris.rrpg.remoterpg.security;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.service.Users;

import java.util.Locale;

/**
 * Who owns table projects: the Google email signed in on this browser, if its user is approved (see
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
        String email = approvedGoogleEmail(request);
        if (email != null) {
            return email;
        }
        return auth.requireGoogleLogin() ? null : LOCAL;
    }

    private String approvedGoogleEmail(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session == null) {
            return null;
        }
        Object stored = session.getAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY);
        if (stored instanceof SecurityContext context
                && context.getAuthentication() instanceof OAuth2AuthenticationToken token) {
            if (!users.roleOf(token).map(Users.ServerRole::canHost).orElse(false)) {
                return null;
            }
            Object claim = token.getPrincipal().getAttribute("email");
            return claim == null ? null : claim.toString().trim().toLowerCase(Locale.ROOT);
        }
        return null;
    }
}
