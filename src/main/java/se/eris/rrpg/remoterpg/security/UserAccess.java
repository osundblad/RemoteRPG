package se.eris.rrpg.remoterpg.security;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.service.Users;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * What a sign-in (Google, Discord or Telegram) may do right now: its role is worked out on every request (see
 * {@link Users}), so the authorities kept with the sign-in never go stale.
 */
@Component
public class UserAccess {

    /**
     * The sign-in on a browser as its user is now: the account it signed in with, its user (null when the account has
     * none, which a sign-in records), and what it may do now.
     */
    public record SignedIn(Users.Account account, AppUser user, Users.ServerRole role) {
    }

    /** The request attribute that keeps the request's sign-in as it is now (see {@link #keep}). */
    private static final String SIGNED_IN = UserAccess.class.getName() + ".signedIn";

    private final Users users;
    private final ParticipantRepository participants;

    public UserAccess(Users users, ParticipantRepository participants) {
        this.users = users;
        this.participants = participants;
    }

    /** The account of a sign-in kept with a request (see {@link #accountOf(SignInProvider, OAuth2User)}). */
    public static Optional<Users.Account> accountOf(Authentication authentication) {
        if (!(authentication instanceof OAuth2AuthenticationToken token) || token.getPrincipal().getName() == null) {
            return Optional.empty();
        }
        return SignInProvider.ofRegistration(token.getAuthorizedClientRegistrationId())
                .map(provider -> accountOf(provider, token.getPrincipal()));
    }

    /**
     * The account of a sign-in, from what its provider gave: Google ({@code sub}, {@code email},
     * {@code email_verified}, {@code name}), Discord ({@code id}, {@code email}, {@code verified},
     * {@code global_name} or {@code username}) or Telegram ({@code id}, names, no email). Used both when the user
     * signs in and for every request after. An email counts as verified when the provider says true, as a boolean or
     * as the text "true".
     */
    public static Users.Account accountOf(SignInProvider provider, OAuth2User user) {
        String subject = user.getName();
        return switch (provider) {
            case GOOGLE -> Users.Account.google(text(user, "sub", subject), text(user, "email"),
                    yes(user, "email_verified"), text(user, "name"));
            case DISCORD -> new Users.Account(SignInProvider.DISCORD, subject, text(user, "email"),
                    yes(user, "verified"), text(user, "global_name", text(user, "username")));
            case TELEGRAM -> new Users.Account(SignInProvider.TELEGRAM, subject, null, false,
                    TelegramLogin.displayName(user.getAttributes()));
        };
    }

    private static String text(OAuth2User user, String attribute) {
        return text(user, attribute, null);
    }

    private static String text(OAuth2User user, String attribute, String otherwise) {
        Object value = user.getAttribute(attribute);
        return value == null ? otherwise : value.toString();
    }

    private static boolean yes(OAuth2User user, String attribute) {
        Object value = user.getAttribute(attribute);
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

    /**
     * The sign-in on this browser with its user and role, read once for a request that needs more than one of them;
     * empty for none, or a blocked user. Read once for a request at all when {@link CampaignLoginFilter} read it
     * already (see {@link #keep}).
     */
    @SuppressWarnings("unchecked")
    public Optional<SignedIn> currentSignIn(HttpServletRequest request) {
        if (request.getAttribute(SIGNED_IN) instanceof Optional<?> kept) {
            return (Optional<SignedIn>) kept;
        }
        return signedIn(signIn(request).orElse(null));
    }

    /**
     * The sign-in (as kept with a request: see {@link #accountOf(Authentication)}) with its user and role as they are
     * now; empty for none, or a blocked user.
     */
    public Optional<SignedIn> signedIn(Authentication signIn) {
        return accountOf(signIn)
                .map(account -> {
                    Users.SignIn now = users.signInOf(account);
                    return new SignedIn(account, now.user(), now.role());
                })
                .filter(signedIn -> signedIn.role() != Users.ServerRole.BLOCKED);
    }

    /**
     * Keeps the request's sign-in as {@link CampaignLoginFilter} read it at the start of the request, so that
     * {@link #currentSignIn} does not read it again.
     */
    static void keep(HttpServletRequest request, Optional<SignedIn> signedIn) {
        request.setAttribute(SIGNED_IN, signedIn);
    }

    /** The user signed in on this browser; empty for none, or a blocked one. */
    public Optional<AppUser> currentUser(HttpServletRequest request) {
        return currentSignIn(request).map(SignedIn::user);
    }

    /** The id of the user signed in on this browser; empty for none, or a blocked one. */
    public Optional<UUID> currentUserId(HttpServletRequest request) {
        return currentUser(request).map(AppUser::getId);
    }

    /**
     * The participant as they are now, when their campaign login still works: they still exist (were not removed, nor
     * their campaign deleted), and are no user who has been blocked. Empty otherwise.
     */
    public Optional<Participant> activeParticipant(UUID participantId) {
        return participants.findById(participantId)
                .filter(participant -> participant.getUserId() == null || !users.isBlocked(participant.getUserId()));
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
