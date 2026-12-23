package se.eris.rrpg.remoterpg.security;

import jakarta.servlet.http.HttpServletRequest;
import org.jspecify.annotations.Nullable;
import org.springframework.security.oauth2.client.oidc.userinfo.OidcUserRequest;
import org.springframework.security.oauth2.client.userinfo.OAuth2UserRequest;
import org.springframework.security.oauth2.client.userinfo.OAuth2UserService;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.security.oauth2.core.oidc.user.OidcUserAuthority;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

import java.net.URL;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Records a sign-in, whichever way it comes (Google, Discord or Telegram), and turns away a blocked user: a new user
 * starts as pending (see AccessControl.md), and only a blocked one is refused. The roles are not kept with the
 * sign-in: {@link CampaignLoginFilter} works them out on every request, so approving or blocking takes effect at once.
 */
@Component
public class SignIns {

    /** Why a blocked user's sign-in is refused. */
    public static final String BLOCKED = "This account is blocked";

    private final Users users;
    private final SignInLinking linking;
    private final SessionLogin logins;
    private final ParticipantSockets sockets;
    private final VisitsEnded visitsEnded;

    public SignIns(Users users, SignInLinking linking, SessionLogin logins, ParticipantSockets sockets,
                   VisitsEnded visitsEnded) {
        this.users = users;
        this.linking = linking;
        this.logins = logins;
        this.sockets = sockets;
        this.visitsEnded = visitsEnded;
    }

    /**
     * Records the sign-in of the user the provider gave, made on the browser of {@code request} (null for none): when
     * the user signed in there asked for it, it becomes another way to sign in to their account (see
     * {@link SignInLinking}); otherwise it is an account of its own. What a superadmin signed in there before had
     * switched to ends, also in tabs still open: it is not the next user's.
     *
     * @throws OAuth2AuthenticationException ({@code blocked}) when the user is blocked
     */
    public void record(SignInProvider provider, OAuth2User user, @Nullable HttpServletRequest request) {
        UUID signedInUser = request == null ? null : linking.target(request).orElse(null);
        Users.Account account = UserAccess.accountOf(provider, user);
        Users.Recorded recorded = users.record(account, signedInUser);
        if (recorded.role() == Users.ServerRole.BLOCKED) {
            throw new OAuth2AuthenticationException(new OAuth2Error("blocked"), BLOCKED);
        }
        if (request != null) {
            // Before the new sign-in is kept: a switch that says nothing of being one is ended while the superadmin
            // before is still signed in (see SessionLogin)
            List<UUID> visited = logins.endVisits(request);
            if (!visited.isEmpty()) {
                // A request or a connection that read the session before this copy of it is written counts no more
                visitsEnded.ended(request.getSession(true).getId());
            }
            visited.forEach(participantId -> sockets.close(participantId, ParticipantSockets.ROLE_CHANGED));
            // Kept with the sign-in, which counts only until its user is blocked next (see UserAccess)
            UserAccess.keepSignIn(request.getSession(true), account, recorded.timesBlocked());
            // The browser's open connections were let in with whoever was signed in before, which the owner's rights
            // go by: they open again, with this sign-in
            logins.toSignOut(request).forEach(login ->
                    sockets.close(login.participantId(), ParticipantSockets.ROLE_CHANGED));
        }
    }

    /**
     * Loads Google's user (OpenID Connect) with {@code delegate} and records the sign-in. The user is kept with its
     * token's claims as text where Spring made a URL of one (the issuer): the HTTP session then holds no URL, which
     * looks its host up whenever it is hashed, so reading the session back allows none
     * ({@code SessionAttributeReading}).
     */
    public OAuth2UserService<OidcUserRequest, OidcUser> google(OAuth2UserService<OidcUserRequest, OidcUser> delegate) {
        return request -> {
            OidcUser user = withoutUrls(delegate.loadUser(request), request);
            record(SignInProvider.GOOGLE, user, currentRequest());
            return user;
        };
    }

    /**
     * The user with every URL among its token's claims as its text, in the token and in the authorities holding it,
     * named by the attribute the client's registration names (the token's subject when it names none).
     */
    public static OidcUser withoutUrls(OidcUser user, OidcUserRequest request) {
        OidcIdToken token = user.getIdToken();
        Map<String, Object> claims = new LinkedHashMap<>();
        token.getClaims().forEach((name, value) ->
                claims.put(name, value instanceof URL url ? url.toExternalForm() : value));
        OidcIdToken plain = new OidcIdToken(token.getTokenValue(), token.getIssuedAt(), token.getExpiresAt(), claims);
        List<GrantedAuthority> authorities = user.getAuthorities().stream()
                .map(authority -> authority instanceof OidcUserAuthority oidc
                        ? new OidcUserAuthority(oidc.getAuthority(), plain, oidc.getUserInfo())
                        : (GrantedAuthority) authority)
                .toList();
        String nameKey = request.getClientRegistration().getProviderDetails().getUserInfoEndpoint()
                .getUserNameAttributeName();
        return StringUtils.hasText(nameKey) ? new DefaultOidcUser(authorities, plain, user.getUserInfo(), nameKey)
                : new DefaultOidcUser(authorities, plain, user.getUserInfo());
    }

    /**
     * Loads the user of a plain OAuth2 sign-in (not OpenID Connect: Discord's) with {@code delegate} and records the
     * sign-in under the provider its client is registered for: Discord gives the account's id, email, whether Discord
     * verified it, and its names.
     */
    public OAuth2UserService<OAuth2UserRequest, OAuth2User> plainOAuth2(
            OAuth2UserService<OAuth2UserRequest, OAuth2User> delegate) {
        return request -> {
            SignInProvider provider = providerOf(request.getClientRegistration().getRegistrationId());
            OAuth2User user = delegate.loadUser(request);
            record(provider, user, currentRequest());
            return user;
        };
    }

    /** The provider of an OAuth2 client's registration id; a client of no provider the app knows signs nobody in. */
    static SignInProvider providerOf(String registrationId) {
        return SignInProvider.ofRegistration(registrationId).orElseThrow(() -> new OAuth2AuthenticationException(
                new OAuth2Error("unknown_provider"), "Signing in with " + registrationId + " is not set up"));
    }

    /** The request of the sign-in under way on this thread; null outside one. */
    private static @Nullable HttpServletRequest currentRequest() {
        return RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes attributes
                ? attributes.getRequest()
                : null;
    }
}
