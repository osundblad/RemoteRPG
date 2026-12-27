package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.security.oauth2.client.registration.ClientRegistration;
import org.springframework.security.oauth2.core.AuthorizationGrantType;
import org.springframework.mock.web.MockHttpServletRequest;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.dto.AppVersion;
import se.eris.rrpg.remoterpg.dto.AuthStatus;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.RemovedSignIns;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.security.SignInClients;
import se.eris.rrpg.remoterpg.security.SignInLinking;
import se.eris.rrpg.remoterpg.security.SignIns;
import se.eris.rrpg.remoterpg.security.SignedInRequests;
import se.eris.rrpg.remoterpg.security.TelegramLogin;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.security.VisitsEnded;
import se.eris.rrpg.remoterpg.service.AppBuild;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.ws.ClientFrames;
import se.eris.rrpg.remoterpg.ws.ConnectionCheck;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;
import se.eris.rrpg.remoterpg.ws.WaitingFrames;

import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import java.util.function.Function;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/** Which ways to sign in the home page is offered. */
class AuthControllerTests {

    /** The build that runs, which only approved users are told. */
    private static final AppVersion BUILD = new AppVersion(Instant.parse("2026-12-15T05:41:23Z"), "c570d8df");

    /** The OAuth2 clients of these providers, set up. */
    private static SignInClients clients(SignInProvider... providers) {
        return new SignInClients(Arrays.stream(providers).map(SignInProvider::registrationId)
                .collect(Collectors.toMap(Function.identity(), id -> ClientRegistration.withRegistrationId(id)
                        .clientId(id + "-client")
                        .authorizationGrantType(AuthorizationGrantType.AUTHORIZATION_CODE)
                        .redirectUri("{baseUrl}/login/oauth2/code/{registrationId}")
                        .authorizationUri("https://example.com/authorize")
                        .tokenUri("https://example.com/token")
                        .build())));
    }

    private static AuthController controller(boolean gate, SignInClients clients, String telegramToken) {
        Users users = mock(Users.class);
        UserAccess access = new UserAccess(users, mock(ParticipantRepository.class));
        SignInLinking linking = new SignInLinking(access);
        SessionLogin logins = new SessionLogin(access, mock(ParticipantSockets.class));
        return new AuthController(new RrpgAuthProperties(gate, List.of()), access,
                new SignIns(users, linking, logins, new VisitsEnded()),
                new TelegramLogin(telegramToken), linking, logins,
                clients, users, build(BUILD), new SignedInRequests(), new RemovedSignIns());
    }

    /** Which build runs, as the jar's build info names it. */
    private static AppBuild build(AppVersion version) {
        AppBuild build = mock(AppBuild.class);
        when(build.version()).thenReturn(Optional.of(version));
        return build;
    }

    /** The status for a browser nobody is signed in on. */
    private static AuthStatus status(AuthController controller) {
        return controller.status(new MockHttpServletRequest());
    }

    @Test
    void offersOnlyWhatIsSetUp_GoogleOrDiscordOrBoth() {
        assertThat(status(controller(true, clients(SignInProvider.GOOGLE), "")).providers()).containsExactly("GOOGLE");
        assertThat(status(controller(true, clients(SignInProvider.DISCORD), "")).providers())
                .containsExactly("DISCORD");
        AuthStatus all = status(controller(true, clients(SignInProvider.DISCORD, SignInProvider.GOOGLE), "42:token"));
        assertThat(all.providers()).containsExactly("GOOGLE", "DISCORD", "TELEGRAM");
        assertThat(all.telegramBotId()).isEqualTo("42");
        assertThat(all.signInMethods()).as("nobody signed in").isEmpty();
    }

    @Test
    void offersTelegramAlone_whenNoClientIsSetUp() {
        assertThat(status(controller(true, clients(), "42:token")).providers()).containsExactly("TELEGRAM");
    }

    @Test
    void offersNothingWithoutTheSignInGate() {
        AuthStatus open = status(controller(false, clients(SignInProvider.GOOGLE, SignInProvider.DISCORD), "42:token"));

        assertThat(open.providers()).isEmpty();
        assertThat(open.signInMethods()).isEmpty();
    }

    /**
     * Which build runs is for approved users only (see DevSignInTests for the roles): not for a visitor who is not
     * signed in, nor on a server that needs no sign-in, where there is no signing in to come first.
     */
    @Test
    void tellsTheBuildToNobodyWhoIsNotSignedIn_withTheSignInGateOrWithout() {
        assertThat(status(controller(true, clients(SignInProvider.GOOGLE), "")).version()).isNull();
        assertThat(status(controller(false, clients(), "")).version()).isNull();
    }

    /** A sign-in at the same moment took what the session held along: the browser is not told it is signed out. */
    @Test
    void aSignOutThatASignInOvertookIsRefused() {
        SessionLogin logins = mock(SessionLogin.class);
        MockHttpServletRequest request = new MockHttpServletRequest();
        AuthController controller = new AuthController(new RrpgAuthProperties(true, List.of()),
                mock(UserAccess.class), mock(SignIns.class), new TelegramLogin(""), mock(SignInLinking.class), logins,
                clients(), mock(Users.class), build(BUILD), new SignedInRequests(), new RemovedSignIns());
        when(logins.signOut(request)).thenReturn(true, false);

        controller.signOut(request);

        refused(() -> controller.signOut(request), HttpStatus.CONFLICT, "Sign out again");
    }
}
