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
import org.springframework.security.oauth2.core.oidc.OidcUserInfo;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.security.oauth2.core.oidc.user.OidcUserAuthority;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.security.oauth2.core.user.OAuth2UserAuthority;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.service.Users;

import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Records a sign-in, whichever way it comes (Google, Discord or Telegram), and turns away a blocked user: a new user
 * starts as pending (see AccessControl.md), and only a blocked one is refused. The roles are not kept with the
 * sign-in: {@link CampaignLoginFilter} works them out on every request, so approving or blocking takes effect at once.
 */
@Component
public class SignIns {

    /** Why a blocked user's sign-in is refused. */
    public static final String BLOCKED = "This account is blocked";
    /**
     * The error of a sign-in to be added to the account signed in on the browser, of somebody who has an account of
     * their own already; its description is the provider's name.
     */
    public static final String TAKEN = "taken";
    /**
     * The error of a sign-in that was to be made once more with one of the user's ways to sign in, and was made with
     * another account; its description is the provider's name.
     */
    public static final String DIFFERENT = "different";
    /** The error of a sign-in that would add one more way to sign in than a user may add in a day. */
    public static final String OFTEN = "often";
    /** The error of a sign-in to be added to the account signed in on the browser, which has as many as it may have. */
    public static final String FULL = "full";
    /**
     * The error of a sign-in nobody asked to add, with the verified email of an account that has as many ways to sign
     * in as it may have.
     */
    public static final String EMAIL_FULL = "email-full";
    /**
     * The errors of a sign-in that is refused though its user is not blocked: the browser stays signed in as it was,
     * and the pages say why by the code (home-page.ts and telegram-login.js).
     */
    private static final Set<String> CHANGES_NOTHING = Set.of(TAKEN, DIFFERENT, OFTEN, FULL, EMAIL_FULL);

    /** Whether the sign-in was refused though its user is not blocked: the pages say why by its error code. */
    public static boolean changesNothing(OAuth2AuthenticationException refused) {
        return CHANGES_NOTHING.contains(refused.getError().getErrorCode());
    }

    /** How many times a sign-in is recorded at most, each time the new user's name was taken at the same moment. */
    private static final int MOST_TRIES = 5;

    private final Users users;
    private final SignInLinking linking;
    private final SessionLogin logins;
    private final VisitsEnded visitsEnded;

    public SignIns(Users users, SignInLinking linking, SessionLogin logins, VisitsEnded visitsEnded) {
        this.users = users;
        this.linking = linking;
        this.logins = logins;
        this.visitsEnded = visitsEnded;
    }

    /**
     * Records the sign-in of the user the provider gave, made on the browser of {@code request} (null for none): when
     * the user signed in there asked for it, it becomes another way to sign in to their account (see
     * {@link SignInLinking}); otherwise it is an account of its own. What a superadmin signed in there before had
     * switched to ends, also in tabs still open: it is not the next user's. The campaign logins of the user's own
     * places go on with this way to sign in.
     *
     * @throws OAuth2AuthenticationException ({@code blocked}) when the user is blocked, ({@value #TAKEN}) when it is to
     *                                       be added to the account signed in, and has another one already, or
     *                                       ({@value #DIFFERENT}) when it is not the one to be signed in with once
     *                                       more, or ({@value #OFTEN}) when too many were added in a day, or
     *                                       ({@value #FULL}, {@value #EMAIL_FULL}) when the account it would be added
     *                                       to has as many as it may have: the browser stays signed in as it was, and
     *                                       nothing is changed
     */
    public void record(SignInProvider provider, OAuth2User user, @Nullable HttpServletRequest request) {
        Users.AskedFor asked = request == null ? null : linking.target(request).orElse(null);
        Users.Account account = UserAccess.accountOf(provider, user);
        Users.Recorded recorded;
        try {
            recorded = recorded(account, asked);
        } catch (Users.AnotherAccount taken) {
            throw new OAuth2AuthenticationException(new OAuth2Error(taken.again() ? DIFFERENT : TAKEN,
                    provider.name(), null), taken);
        } catch (Users.TooManyAdded tooMany) {
            throw new OAuth2AuthenticationException(new OAuth2Error(OFTEN, provider.name(), null), tooMany);
        } catch (Users.TooManyWays full) {
            if (full.blocked()) {
                throw refusedAsBlocked();
            }
            throw new OAuth2AuthenticationException(new OAuth2Error(full.asked() ? FULL : EMAIL_FULL,
                    provider.name(), null), full);
        }
        if (recorded.role() == Users.ServerRole.BLOCKED) {
            throw refusedAsBlocked();
        }
        if (request != null) {
            // Before the new sign-in is kept: a switch that says nothing of being one is ended while the superadmin
            // before is still signed in (see SessionLogin)
            if (logins.endVisits(request)) {
                // A request or a connection that read the session before this copy of it is written counts no more
                visitsEnded.ended(request.getSession(true).getId());
            }
            // Kept with the sign-in, which counts only until its user is blocked next (see UserAccess)
            UserAccess.keepSignIn(request.getSession(true), account, recorded.timesBlocked());
            logins.madeWith(request, recorded.userId(), recorded.way());
            // The browser's open connections were let in with whoever was signed in before, which the owner's rights
            // go by: they open again, with this sign-in
            logins.reopenConnections(request);
        }
    }

    /** Records the sign-in, once more when the name of the user it makes was taken at the same moment. */
    private Users.Recorded recorded(Users.Account account, Users.@Nullable AskedFor asked) {
        for (int left = MOST_TRIES - 1; ; left--) {
            try {
                return users.recordAsked(account, asked);
            } catch (Users.NameJustTaken taken) {
                if (left == 0) {
                    throw taken;
                }
            }
        }
    }

    private static OAuth2AuthenticationException refusedAsBlocked() {
        return new OAuth2AuthenticationException(new OAuth2Error("blocked"), BLOCKED);
    }

    /**
     * Loads Google's user (OpenID Connect) with {@code delegate} and records the sign-in. The user is kept as the HTTP
     * session keeps it ({@link #asKept}).
     */
    public OAuth2UserService<OidcUserRequest, OidcUser> google(OAuth2UserService<OidcUserRequest, OidcUser> delegate) {
        return request -> {
            OidcUser user = asKept(delegate.loadUser(request), request);
            record(SignInProvider.GOOGLE, user, currentRequest());
            return user;
        };
    }

    /**
     * Google's user as the HTTP session keeps it ({@link SessionAttributeJson}), so that the one read back is the same:
     * its token's claims and its user info {@link SessionAttributeJson#plain plain} (the issuer, a URL, as its text; the
     * times as epoch seconds), in the token and in the authorities holding it; the token without the signed token
     * itself, which nothing reads after the sign-in ({@link SessionAttributeJson#ID_TOKEN_NOT_KEPT}); named by the
     * attribute the client's registration names (the token's subject when it names none).
     */
    public static OidcUser asKept(OidcUser user, OidcUserRequest request) {
        OidcIdToken token = user.getIdToken();
        OidcIdToken kept = new OidcIdToken(SessionAttributeJson.ID_TOKEN_NOT_KEPT, token.getIssuedAt(),
                token.getExpiresAt(), SessionAttributeJson.plainMap(token.getClaims()));
        OidcUserInfo info = user.getUserInfo() == null ? null
                : new OidcUserInfo(SessionAttributeJson.plainMap(user.getUserInfo().getClaims()));
        List<GrantedAuthority> authorities = user.getAuthorities().stream()
                .map(authority -> authority instanceof OidcUserAuthority oidc
                        ? new OidcUserAuthority(oidc.getAuthority(), kept, info, oidc.getUserNameAttributeName())
                        : (GrantedAuthority) authority)
                .toList();
        String nameKey = nameKeyOf(request);
        return StringUtils.hasText(nameKey) ? new DefaultOidcUser(authorities, kept, info, nameKey)
                : new DefaultOidcUser(authorities, kept, info);
    }

    /**
     * A plain OAuth2 sign-in's user (Discord's) as the HTTP session keeps it ({@link SessionAttributeJson}), so that
     * the one read back is the same: its attributes {@link SessionAttributeJson#plain plain}, in the user and in its
     * authorities, named by the attribute the client's registration names (the one that holds its name when it names
     * none).
     */
    static OAuth2User asKept(OAuth2User user, OAuth2UserRequest request) {
        Map<String, Object> attributes = SessionAttributeJson.plainMap(user.getAttributes());
        List<GrantedAuthority> authorities = user.getAuthorities().stream()
                .map(authority -> authority instanceof OAuth2UserAuthority own
                        ? new OAuth2UserAuthority(own.getAuthority(), attributes, own.getUserNameAttributeName())
                        : (GrantedAuthority) authority)
                .toList();
        String nameKey = nameKeyOf(request);
        return new DefaultOAuth2User(authorities, attributes,
                StringUtils.hasText(nameKey) ? nameKey : SessionAttributeJson.nameAttributeOf(user));
    }

    /** The attribute the client's registration names its users by; null or blank when it names none. */
    private static @Nullable String nameKeyOf(OAuth2UserRequest request) {
        return request.getClientRegistration().getProviderDetails().getUserInfoEndpoint().getUserNameAttributeName();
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
            OAuth2User user = asKept(delegate.loadUser(request), request);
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
