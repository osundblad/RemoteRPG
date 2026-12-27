package se.eris.rrpg.remoterpg.security;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.client.oidc.userinfo.OidcUserRequest;
import org.springframework.security.oauth2.client.registration.ClientRegistration;
import org.springframework.security.oauth2.client.userinfo.OAuth2UserRequest;
import org.springframework.security.oauth2.client.userinfo.OAuth2UserService;
import org.springframework.security.oauth2.core.AuthorizationGrantType;
import org.springframework.security.oauth2.core.OAuth2AccessToken;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.OidcUserInfo;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.security.oauth2.core.oidc.user.OidcUserAuthority;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

import java.net.URI;
import java.net.URL;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * A sign-in with Google or Discord is recorded as the account the provider gave, and a blocked user is turned away;
 * a plain OAuth2 sign-in is recorded under the provider its client is registered for, and only a known one.
 */
class SignInsTests {

    private final Users users = mock(Users.class);
    private final ParticipantSockets sockets = mock(ParticipantSockets.class);
    private final UserAccess access = mock(UserAccess.class);
    private final VisitsEnded visitsEnded = new VisitsEnded();
    private final SignIns signIns = new SignIns(users, mock(SignInLinking.class), new SessionLogin(access, sockets),
            visitsEnded);

    private final OidcUser google = new DefaultOidcUser(List.of(), new OidcIdToken("token", Instant.now(),
            Instant.now().plusSeconds(60), Map.of("sub", "g-1", "email", "someone@example.com",
            "email_verified", true, "name", "Someone")));
    private final OAuth2User discord = new DefaultOAuth2User(List.of(),
            Map.of("id", "d-1", "email", "someone@example.com", "verified", true, "username", "someone"), "id");

    private static Users.Recorded recorded(Users.ServerRole role, int timesBlocked) {
        return new Users.Recorded(role, timesBlocked, UUID.randomUUID(), UUID.randomUUID());
    }

    private static OAuth2AccessToken accessToken() {
        return new OAuth2AccessToken(OAuth2AccessToken.TokenType.BEARER, "access", Instant.now(),
                Instant.now().plusSeconds(60));
    }

    private static ClientRegistration client(String registrationId) {
        return ClientRegistration.withRegistrationId(registrationId)
                .clientId("client")
                .authorizationGrantType(AuthorizationGrantType.AUTHORIZATION_CODE)
                .redirectUri("{baseUrl}/login/oauth2/code/{registrationId}")
                .authorizationUri("https://example.com/authorize")
                .tokenUri("https://example.com/token")
                .build();
    }

    @SuppressWarnings("unchecked")
    private OidcUser signInWithGoogle() {
        OAuth2UserService<OidcUserRequest, OidcUser> loaded = mock(OAuth2UserService.class);
        when(loaded.loadUser(any())).thenReturn(google);
        OidcUserRequest request = new OidcUserRequest(client("google"), accessToken(), google.getIdToken());
        return signIns.google(loaded).loadUser(request);
    }

    @SuppressWarnings("unchecked")
    private OAuth2User signInWithDiscord() {
        OAuth2UserService<OAuth2UserRequest, OAuth2User> loaded = mock(OAuth2UserService.class);
        when(loaded.loadUser(any())).thenReturn(discord);
        return signIns.plainOAuth2(loaded).loadUser(new OAuth2UserRequest(client("discord"), accessToken()));
    }

    @Test
    void aGoogleSignInIsRecorded() {
        when(users.recordAsked(any(), isNull())).thenReturn(recorded(Users.ServerRole.PENDING, 0));

        OidcUser signedIn = signInWithGoogle();
        assertThat(signedIn.getName()).isEqualTo("g-1");
        assertThat(signedIn.getClaims()).isEqualTo(google.getClaims());
        verify(users).recordAsked(Users.Account.google("g-1", "someone@example.com", true, "Someone"), null);
    }

    /**
     * Google's token keeps its issuer as a URL and its times as moments: the user signed in keeps them as the session
     * does (text, epoch seconds), in the token and in the authority holding the token, without the signed token itself,
     * and is named as the registration says.
     */
    @Test
    void aGoogleSignInIsKeptAsTheSessionKeepsIt() throws Exception {
        Instant now = Instant.parse("2026-12-23T10:00:00Z");
        OidcIdToken token = new OidcIdToken("token", now, now.plusSeconds(3600), Map.of("sub", "g-1",
                "iss", URI.create("https://accounts.google.com").toURL(), "email", "someone@example.com", "iat", now));
        OidcUserInfo info = new OidcUserInfo(Map.of("sub", "g-1", "name", "Someone"));
        OidcUser loaded = new DefaultOidcUser(List.of(new OidcUserAuthority(token, info),
                new SimpleGrantedAuthority("SCOPE_openid")), token, info, "email");
        ClientRegistration registration = ClientRegistration.withRegistrationId("google").clientId("client")
                .authorizationGrantType(AuthorizationGrantType.AUTHORIZATION_CODE)
                .redirectUri("{baseUrl}/login/oauth2/code/{registrationId}")
                .authorizationUri("https://example.com/authorize").tokenUri("https://example.com/token")
                .userNameAttributeName("email").build();

        OidcUser kept = SignIns.asKept(loaded, new OidcUserRequest(registration, accessToken(), token));

        assertThat(kept.getIdToken().getClaims()).containsEntry("iss", "https://accounts.google.com")
                .containsEntry("iat", (int) now.getEpochSecond())
                .allSatisfy((name, value) -> assertThat(value).isNotInstanceOf(URL.class));
        assertThat(kept.getIdToken().getTokenValue()).isEqualTo(SessionAttributeJson.ID_TOKEN_NOT_KEPT);
        assertThat(kept.getIdToken().getIssuedAt()).isEqualTo(now);
        assertThat(kept.getIssuer()).hasToString("https://accounts.google.com");
        assertThat(kept.getName()).isEqualTo("someone@example.com");
        assertThat(kept.getAuthorities()).hasSize(2).first().isInstanceOfSatisfying(OidcUserAuthority.class,
                authority -> assertThat(authority.getIdToken()).isSameAs(kept.getIdToken()));
        assertThat(kept.getUserInfo()).isEqualTo(info);
    }

    @Test
    void aBlockedUsersGoogleSignInIsRefused() {
        when(users.recordAsked(any(), isNull())).thenReturn(recorded(Users.ServerRole.BLOCKED, 0));

        assertThatThrownBy(this::signInWithGoogle)
                .isInstanceOfSatisfying(OAuth2AuthenticationException.class, refused ->
                        assertThat(refused.getError().getErrorCode()).isEqualTo("blocked"))
                .hasMessage("This account is blocked");
    }

    @Test
    void aDiscordSignInIsRecordedAsDiscords() {
        when(users.recordAsked(any(), isNull())).thenReturn(recorded(Users.ServerRole.USER, 0));

        assertThat(signInWithDiscord()).as("as the session keeps it").isEqualTo(discord);
        verify(users).recordAsked(new Users.Account(SignInProvider.DISCORD, "d-1", "someone@example.com", true,
                "someone"), null);
    }

    @Test
    void aBlockedUsersDiscordSignInIsRefused() {
        when(users.recordAsked(any(), isNull())).thenReturn(recorded(Users.ServerRole.BLOCKED, 0));

        assertThatThrownBy(this::signInWithDiscord)
                .isInstanceOfSatisfying(OAuth2AuthenticationException.class, refused ->
                        assertThat(refused.getError().getErrorCode()).isEqualTo("blocked"))
                .hasMessage("This account is blocked");
    }

    /**
     * Somebody signing in where a superadmin was signed in, without signing out, does not take over what that one had
     * switched to: those logins end, with the connections of tabs still open. The browser's own logins stay.
     */
    @Test
    void aSignInEndsWhatASuperadminBeforeItHadSwitchedTo_andNoOtherLogin() {
        MockHttpServletRequest browser = new MockHttpServletRequest();
        SessionLogin logins = new SessionLogin(mock(UserAccess.class), sockets);
        ParticipantPrincipal visit = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM, false,
                true);
        ParticipantPrincipal own = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.PLAYER);
        logins.login(visit, browser, UserAccess.KeptWith.GUEST);
        logins.login(own, browser, UserAccess.KeptWith.GUEST);
        when(users.recordAsked(any(), isNull())).thenReturn(recorded(Users.ServerRole.USER, 0));

        signIns.record(SignInProvider.DISCORD, discord, browser);

        assertThat(logins.keptWith(browser, visit.participantId())).isEmpty();
        assertThat(logins.keptWith(browser, own.participantId())).isPresent();
        verify(sockets).closeBrowser(browser.getSession().getId());
        verifyNoMoreInteractions(sockets);
    }

    /**
     * A request or a WebSocket handshake that read the browser's session just before the sign-in still holds the
     * switch: the sign-in marks when the browser's switches ended, so that a login of one kept before counts no more.
     * A browser without switches is not remembered.
     */
    @Test
    void aSignInMarksWhenTheBrowsersSwitchesEnded() {
        MockHttpServletRequest browser = new MockHttpServletRequest();
        new SessionLogin(access, sockets).login(new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM, false,
                true), browser, UserAccess.KeptWith.GUEST);
        String httpSession = browser.getSession().getId();
        when(users.recordAsked(any(), isNull())).thenReturn(recorded(Users.ServerRole.USER, 0));

        signIns.record(SignInProvider.DISCORD, discord, browser);

        assertThat(visitsEnded.endedSince(httpSession, System.currentTimeMillis() - 1000)).isTrue();
        signIns.record(SignInProvider.DISCORD, discord, new MockHttpServletRequest());
        assertThat(visitsEnded.remembered()).isOne();
    }

    /**
     * The browser's open connections were let in with whoever was signed in before, whose rights the owner's commands
     * go by: a sign-in closes them, so that they open again with it.
     */
    @Test
    void aSignInClosesTheBrowsersConnections_toOpenAgainWithIt() {
        MockHttpServletRequest browser = new MockHttpServletRequest();
        ParticipantPrincipal owners = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM);
        new SessionLogin(access, sockets).login(owners, browser, new UserAccess.KeptWith(UUID.randomUUID(), 0));
        when(users.recordAsked(any(), isNull())).thenReturn(recorded(Users.ServerRole.USER, 0));

        signIns.record(SignInProvider.DISCORD, discord, browser);

        verify(sockets).closeBrowser(browser.getSession().getId());
    }

    /**
     * A superadmin's switch to a guest game master's place made before switches were marked says nothing of being
     * one: while a superadmin is signed in on the browser it counts as one, so the next person who signs in there does
     * not get it.
     */
    @Test
    void aSwitchFromBeforeSwitchesWereMarkedEndsAtTheNextSignIn() {
        MockHttpServletRequest browser = new MockHttpServletRequest();
        ParticipantPrincipal unmarked = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM);
        browser.getSession(true).setAttribute(SessionLogin.PREFIX + unmarked.participantId(),
                new SessionLogin.Kept(unmarked, 1, 0, null, null));
        when(access.superadmin(browser)).thenReturn(true);
        when(users.recordAsked(any(), isNull())).thenReturn(recorded(Users.ServerRole.USER, 0));

        signIns.record(SignInProvider.DISCORD, discord, browser);

        assertThat(browser.getSession().getAttribute(SessionLogin.PREFIX + unmarked.participantId())).isNull();
        verify(sockets).closeBrowser(browser.getSession().getId());
    }

    /**
     * The sign-in's browser keeps how many times its user had been blocked, as the sign-in read it, so that it counts
     * only until the next block (see UserAccess); a refused sign-in keeps nothing.
     */
    @Test
    void theBrowserKeepsHowManyTimesTheUserHadBeenBlocked_andARefusedSignInNothing() {
        MockHttpServletRequest browser = new MockHttpServletRequest();
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(browser));
        try {
            when(users.recordAsked(any(), isNull())).thenReturn(recorded(Users.ServerRole.USER, 3));
            signInWithGoogle();
            assertThat(browser.getSession().getAttribute(UserAccess.SIGN_IN_KEPT))
                    .isEqualTo(new UserAccess.SignInKept(SignInProvider.GOOGLE, "g-1", 3));

            MockHttpServletRequest blocked = new MockHttpServletRequest();
            RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(blocked));
            when(users.recordAsked(any(), isNull())).thenReturn(recorded(Users.ServerRole.BLOCKED, 3));
            assertThatThrownBy(this::signInWithDiscord).isInstanceOf(OAuth2AuthenticationException.class);
            assertThat(blocked.getSession(false)).isNull();
        } finally {
            RequestContextHolder.resetRequestAttributes();
        }
    }

    /** Nothing was saved of a sign-in whose new user's name somebody took meanwhile: it is recorded once more. */
    @Test
    void aSignInWhoseNewUsersNameWasJustTakenIsRecordedOnceMore() {
        when(users.recordAsked(any(), isNull())).thenThrow(Users.NameJustTaken.class)
                .thenReturn(recorded(Users.ServerRole.PENDING, 0));

        assertThat(signInWithDiscord().getName()).isEqualTo("d-1");

        verify(users, times(2)).recordAsked(any(), isNull());
    }

    @Test
    void aSignInIsNotRecordedOverAndOver() {
        when(users.recordAsked(any(), isNull())).thenThrow(Users.NameJustTaken.class);

        assertThatThrownBy(this::signInWithDiscord).isInstanceOf(Users.NameJustTaken.class);

        verify(users, times(5)).recordAsked(any(), isNull());
    }

    @Test
    void theProviderIsTheOneOfTheClientsRegistration() {
        assertThat(SignIns.providerOf("discord")).isEqualTo(SignInProvider.DISCORD);
        assertThat(SignIns.providerOf("google")).isEqualTo(SignInProvider.GOOGLE);
    }

    @Test
    void aClientOfAnUnknownProviderSignsNobodyIn() {
        assertThatThrownBy(() -> SignIns.providerOf("github"))
                .isInstanceOf(OAuth2AuthenticationException.class)
                .hasMessage("Signing in with github is not set up");
    }
}
