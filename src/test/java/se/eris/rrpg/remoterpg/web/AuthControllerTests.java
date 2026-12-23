package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.client.registration.ClientRegistration;
import org.springframework.security.oauth2.core.AuthorizationGrantType;
import org.springframework.mock.web.MockHttpServletRequest;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.dto.AppVersion;
import se.eris.rrpg.remoterpg.dto.AuthStatus;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.security.SignInClients;
import se.eris.rrpg.remoterpg.security.SignInLinking;
import se.eris.rrpg.remoterpg.security.SignIns;
import se.eris.rrpg.remoterpg.security.SignedInRequests;
import se.eris.rrpg.remoterpg.security.TelegramLogin;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.AppBuild;
import se.eris.rrpg.remoterpg.service.SiteNotice;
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
        return controller(gate, clients, telegramToken, mock(SiteNotice.class));
    }

    private static AuthController controller(boolean gate, SignInClients clients, String telegramToken,
                                             SiteNotice notice) {
        Users users = mock(Users.class);
        UserAccess access = new UserAccess(users, mock(ParticipantRepository.class));
        SignInLinking linking = new SignInLinking(access);
        SessionLogin logins = new SessionLogin(access);
        ParticipantSockets sockets = new ParticipantSockets(mock(ConnectionCheck.class), new WaitingFrames(),
                new ClientFrames());
        return new AuthController(new RrpgAuthProperties(gate, List.of()), access,
                new SignIns(users, linking, logins, sockets),
                new TelegramLogin(telegramToken), linking, logins, sockets, notice,
                clients, users, build(BUILD), new SignedInRequests());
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
    void tellsEverybodyTheHomePagesNotice_withTheSignInGateOrWithout() {
        SiteNotice notice = mock(SiteNotice.class);
        when(notice.current()).thenReturn("Down on Friday evening");

        assertThat(status(controller(true, clients(), "", notice)).notice()).isEqualTo("Down on Friday evening");
        assertThat(status(controller(false, clients(), "", notice)).notice()).isEqualTo("Down on Friday evening");
        assertThat(status(controller(true, clients(), "")).notice()).isNull();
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
}
