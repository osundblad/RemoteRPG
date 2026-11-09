package se.eris.rrpg.remoterpg.security;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;

import java.util.Locale;

/**
 * Who owns table projects: the Google email signed in on this browser. {@link CampaignLoginFilter} makes each
 * request the tab's campaign login, so the Google sign-in is read from the HTTP session. Without the Google gate
 * everyone is the one {@value #LOCAL} owner.
 */
@Component
public class GeneratorOwner {

    public static final String LOCAL = "local";

    private final RrpgAuthProperties auth;

    public GeneratorOwner(RrpgAuthProperties auth) {
        this.auth = auth;
    }

    /** The owner, or null when Google sign-in is required and nobody is signed in. */
    public String of(HttpServletRequest request) {
        String email = googleEmail(request);
        if (email != null) {
            return email;
        }
        return auth.requireGoogleLogin() ? null : LOCAL;
    }

    private static String googleEmail(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session == null) {
            return null;
        }
        Object stored = session.getAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY);
        if (stored instanceof SecurityContext context
                && context.getAuthentication() instanceof OAuth2AuthenticationToken token) {
            Object claim = token.getPrincipal().getAttribute("email");
            return claim == null ? null : claim.toString().trim().toLowerCase(Locale.ROOT);
        }
        return null;
    }
}
