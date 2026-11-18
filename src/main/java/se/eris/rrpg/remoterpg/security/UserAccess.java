package se.eris.rrpg.remoterpg.security;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.service.Users;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * What a Google sign-in may do right now: its role is worked out on every request (see {@link Users}), so the
 * authorities kept with the sign-in never go stale.
 */
@Component
public class UserAccess {

    private final Users users;

    public UserAccess(Users users) {
        this.users = users;
    }

    /** The Google account of a sign-in; empty for anything else. */
    public static Optional<Users.GoogleAccount> accountOf(Authentication authentication) {
        if (!(authentication instanceof OAuth2AuthenticationToken google)) {
            return Optional.empty();
        }
        Object sub = google.getPrincipal().getAttribute("sub");
        Object email = google.getPrincipal().getAttribute("email");
        Object verified = google.getPrincipal().getAttribute("email_verified");
        Object name = google.getPrincipal().getAttribute("name");
        if (sub == null) {
            return Optional.empty();
        }
        return Optional.of(new Users.GoogleAccount(sub.toString(), email == null ? null : email.toString(),
                Boolean.TRUE.equals(verified) || "true".equals(String.valueOf(verified)),
                name == null ? null : name.toString()));
    }

    /**
     * The Google sign-in kept in the request's HTTP session. {@link CampaignLoginFilter} makes each request the tab's
     * campaign login, so the sign-in is read from the session, not from the request's authentication.
     */
    public static Optional<OAuth2AuthenticationToken> googleSignIn(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session == null) {
            return Optional.empty();
        }
        Object stored = session.getAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY);
        return stored instanceof SecurityContext context
                && context.getAuthentication() instanceof OAuth2AuthenticationToken token
                ? Optional.of(token)
                : Optional.empty();
    }

    /** The id of the user signed in with Google on this browser; empty for none, or a blocked one. */
    public Optional<UUID> currentUserId(HttpServletRequest request) {
        return googleSignIn(request).flatMap(UserAccess::accountOf).flatMap(users::userOf).map(AppUser::getId);
    }

    /** Whether the user is blocked now: their campaign logins stop working. */
    public boolean isBlocked(UUID userId) {
        return users.isBlocked(userId);
    }

    /** The sign-in's role now; empty when it is no Google sign-in. */
    public Optional<Users.ServerRole> roleOf(Authentication authentication) {
        return accountOf(authentication).map(users::roleOf);
    }

    /** The authorities of a role: the host role for approved users, and the admin roles above. */
    public static List<GrantedAuthority> authoritiesOf(Users.ServerRole role) {
        List<GrantedAuthority> authorities = new ArrayList<>();
        if (role.canHost()) {
            authorities.add(new SimpleGrantedAuthority("ROLE_" + RrpgAuthProperties.HOST_ROLE));
        }
        if (role.isAdmin()) {
            authorities.add(new SimpleGrantedAuthority("ROLE_" + RrpgAuthProperties.ADMIN_ROLE));
        }
        if (role == Users.ServerRole.SUPERADMIN) {
            authorities.add(new SimpleGrantedAuthority("ROLE_" + RrpgAuthProperties.SUPERADMIN_ROLE));
        }
        return authorities;
    }
}
