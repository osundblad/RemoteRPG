package se.eris.rrpg.remoterpg.security;

import jakarta.servlet.http.HttpServletRequest;
import org.jspecify.annotations.Nullable;
import org.springframework.security.oauth2.client.oidc.userinfo.OidcUserRequest;
import org.springframework.security.oauth2.client.userinfo.OAuth2UserRequest;
import org.springframework.security.oauth2.client.userinfo.OAuth2UserService;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.stereotype.Component;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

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

    public SignIns(Users users, SignInLinking linking, SessionLogin logins, ParticipantSockets sockets) {
        this.users = users;
        this.linking = linking;
        this.logins = logins;
        this.sockets = sockets;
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
            // Kept with the sign-in, which counts only until its user is blocked next (see UserAccess)
            UserAccess.keepSignIn(request.getSession(true), account, recorded.timesBlocked());
            logins.endVisits(request).forEach(visited -> sockets.close(visited, ParticipantSockets.ROLE_CHANGED));
        }
    }

    /** Loads Google's user (OpenID Connect) with {@code delegate} and records the sign-in. */
    public OAuth2UserService<OidcUserRequest, OidcUser> google(OAuth2UserService<OidcUserRequest, OidcUser> delegate) {
        return request -> {
            OidcUser user = delegate.loadUser(request);
            record(SignInProvider.GOOGLE, user, currentRequest());
            return user;
        };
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
