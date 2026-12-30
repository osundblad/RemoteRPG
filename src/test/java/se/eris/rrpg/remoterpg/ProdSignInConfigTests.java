package se.eris.rrpg.remoterpg;

import jakarta.servlet.Filter;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.oauth2.client.registration.ClientRegistration;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.security.oauth2.client.web.OAuth2LoginAuthenticationFilter;
import org.springframework.security.web.FilterChainProxy;
import org.springframework.security.web.authentication.session.SessionAuthenticationStrategy;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.util.ReflectionTestUtils;
import se.eris.rrpg.remoterpg.web.AuthController;

import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The production profile's sign-in setup loads (Google, and Discord once its client is set), and the home page is
 * told which ways to sign in there are. Telegram is left out when no bot token is set.
 */
@Tag(TestTags.SPRING)
@Tag(TestTags.DOCKER)
@Import(TestcontainersConfiguration.class)
@SpringBootTest(properties = {"GOOGLE_CLIENT_ID=google-test", "GOOGLE_CLIENT_SECRET=google-secret",
        "DISCORD_CLIENT_ID=discord-test", "DISCORD_CLIENT_SECRET=discord-secret"})
@ActiveProfiles("prod")
class ProdSignInConfigTests {

    @Autowired
    ClientRegistrationRepository registrations;
    @Autowired
    AuthController auth;
    @Autowired
    FilterChainProxy filters;

    @Test
    void googleAndDiscordAreSetUp() {
        ClientRegistration discord = registrations.findByRegistrationId("discord");

        assertThat(registrations.findByRegistrationId("google").getClientId()).isEqualTo("google-test");
        assertThat(discord.getClientId()).isEqualTo("discord-test");
        assertThat(discord.getProviderDetails().getUserInfoEndpoint().getUserNameAttributeName()).isEqualTo("id");
        assertThat(discord.getScopes()).containsExactlyInAnyOrder("identify", "email");
    }

    @Test
    void theHomePageIsOfferedGoogleAndDiscord() {
        var status = auth.status(new MockHttpServletRequest());

        assertThat(status.loginRequired()).isTrue();
        assertThat(status.providers()).containsExactly("GOOGLE", "DISCORD");
        assertThat(status.telegramBotId()).isNull();
    }

    /**
     * A Google or Discord sign-in moves the browser to a new HTTP session every time, against session fixation, and
     * also when the browser is signed in already: a copy of the session's cookie from before, which whoever used the
     * browser then may have kept, does not hold the next person's sign-in (see SessionLogin).
     */
    @Test
    void aSignInMovesTheBrowserToANewSessionEveryTime() {
        SessionAuthenticationStrategy strategy = signInFilter().map(filter ->
                (SessionAuthenticationStrategy) ReflectionTestUtils.getField(filter, "sessionStrategy")).orElseThrow();
        Authentication google = new TestingAuthenticationToken("someone", null);

        MockHttpServletRequest fresh = new MockHttpServletRequest();
        fresh.getSession(true).setAttribute("an authorization request", "...");
        MockHttpSession before = (MockHttpSession) fresh.getSession();
        strategy.onAuthentication(google, fresh, new MockHttpServletResponse());
        assertThat(fresh.getSession()).as("a new one").isNotSameAs(before);
        assertThat(before.isInvalid()).as("the one before ended, rather than getting a new id").isTrue();

        MockHttpServletRequest loggedIn = new MockHttpServletRequest();
        loggedIn.getSession(true).setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                new SecurityContextImpl(google));
        MockHttpSession signedIn = (MockHttpSession) loggedIn.getSession();
        strategy.onAuthentication(google, loggedIn, new MockHttpServletResponse());
        assertThat(loggedIn.getSession()).as("a new one too").isNotSameAs(signedIn);
        assertThat(signedIn.isInvalid()).as("the one signed in before ended too").isTrue();
    }

    private Optional<Filter> signInFilter() {
        return filters.getFilterChains().stream().flatMap(chain -> chain.getFilters().stream())
                .filter(OAuth2LoginAuthenticationFilter.class::isInstance).findFirst();
    }
}
