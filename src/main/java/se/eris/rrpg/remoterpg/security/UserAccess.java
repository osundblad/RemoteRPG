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
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.service.Users;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * What a sign-in (Google, Discord or Telegram) may do right now: its role is worked out on every request (see {@link Users}), so the
 * authorities kept with the sign-in never go stale.
 */
@Component
public class UserAccess {

    private final Users users;

    public UserAccess(Users users) {
        this.users = users;
    }

    /**
     * The account of a sign-in, from what its provider gave: Google ({@code sub}, {@code email},
     * {@code email_verified}, {@code name}), Discord ({@code id}, {@code email}, {@code verified},
     * {@code global_name} or {@code username}) or Telegram ({@code id}, names, no email). Empty for anything else.
     */
    public static Optional<Users.Account> accountOf(Authentication authentication) {
        if (!(authentication instanceof OAuth2AuthenticationToken token)) {
            return Optional.empty();
        }
        Optional<SignInProvider> provider = SignInProvider.ofRegistration(token.getAuthorizedClientRegistrationId());
        String subject = token.getPrincipal().getName();
        if (provider.isEmpty() || subject == null) {
            return Optional.empty();
        }
        return Optional.of(switch (provider.get()) {
            case GOOGLE -> new Users.Account(SignInProvider.GOOGLE, text(token, "sub", subject), text(token, "email"),
                    yes(token, "email_verified"), text(token, "name"));
            case DISCORD -> new Users.Account(SignInProvider.DISCORD, subject, text(token, "email"),
                    yes(token, "verified"), text(token, "global_name", text(token, "username")));
            case TELEGRAM -> new Users.Account(SignInProvider.TELEGRAM, subject, null, false,
                    TelegramLogin.displayName(token.getPrincipal().getAttributes()));
        });
    }

    private static String text(OAuth2AuthenticationToken token, String attribute) {
        return text(token, attribute, null);
    }

    private static String text(OAuth2AuthenticationToken token, String attribute, String otherwise) {
        Object value = token.getPrincipal().getAttribute(attribute);
        return value == null ? otherwise : value.toString();
    }

    private static boolean yes(OAuth2AuthenticationToken token, String attribute) {
        Object value = token.getPrincipal().getAttribute(attribute);
        return Boolean.TRUE.equals(value) || "true".equals(String.valueOf(value));
    }

    /**
     * The sign-in (Google, Discord or Telegram) kept in the request's HTTP session. {@link CampaignLoginFilter} makes
     * each request the tab's campaign login, so the sign-in is read from the session, not from the request's
     * authentication.
     */
    public static Optional<OAuth2AuthenticationToken> signIn(HttpServletRequest request) {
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

    /** The user signed in on this browser; empty for none, or a blocked one. */
    public Optional<AppUser> currentUser(HttpServletRequest request) {
        return signIn(request).flatMap(UserAccess::accountOf).flatMap(users::userOf);
    }

    /** The id of the user signed in on this browser; empty for none, or a blocked one. */
    public Optional<UUID> currentUserId(HttpServletRequest request) {
        return currentUser(request).map(AppUser::getId);
    }

    /** Whether the user is blocked now: their campaign logins stop working. */
    public boolean isBlocked(UUID userId) {
        return users.isBlocked(userId);
    }

    /** The sign-in's role now; empty when it is no sign-in of a user. */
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
