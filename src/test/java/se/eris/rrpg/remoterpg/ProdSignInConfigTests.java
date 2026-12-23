package se.eris.rrpg.remoterpg;

import jakarta.servlet.Filter;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.context.annotation.Import;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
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
@Import(TestcontainersConfiguration.class)
@SpringBootTest(properties = {"GOOGLE_CLIENT_ID=google-test", "GOOGLE_CLIENT_SECRET=google-secret",
        "DISCORD_CLIENT_ID=discord-test", "DISCORD_CLIENT_SECRET=discord-secret"})
@ActiveProfiles("prod")
@ExtendWith(OutputCaptureExtension.class)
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

    /** Anybody may ask, with any name: it stays out of the log, and leads nowhere. */
    @Test
    void aSignInWithAProviderThereIsNoneOf_leavesNoLineInTheLog(CapturedOutput output) throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/oauth2/authorization/sent-by-a-stranger");
        MockHttpServletResponse response = new MockHttpServletResponse();

        filters.doFilter(request, response, new MockFilterChain());

        assertThat(response.getStatus()).isEqualTo(500);
        assertThat(response.getRedirectedUrl()).isNull();
        assertThat(output.getAll()).doesNotContain("sent-by-a-stranger");
    }

    /**
     * A Google or Discord sign-in gives the browser's HTTP session a new id when it is its first login or sign-in,
     * against session fixation, and not when the browser is logged in already: another tab's request that read the
     * session before would write the old id back (see SessionLogin).
     */
    @Test
    void aSignInRenewsTheSessionIdOnlyWhenItIsTheBrowsersFirst() {
        SessionAuthenticationStrategy strategy = signInFilter().map(filter ->
                (SessionAuthenticationStrategy) ReflectionTestUtils.getField(filter, "sessionStrategy")).orElseThrow();
        Authentication google = new TestingAuthenticationToken("someone", null);

        MockHttpServletRequest fresh = new MockHttpServletRequest();
        fresh.getSession(true).setAttribute("an authorization request", "...");
        String freshId = fresh.getSession().getId();
        strategy.onAuthentication(google, fresh, new MockHttpServletResponse());
        assertThat(fresh.getSession().getId()).as("renewed").isNotEqualTo(freshId);

        MockHttpServletRequest loggedIn = new MockHttpServletRequest();
        loggedIn.getSession(true).setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                new SecurityContextImpl(google));
        String loggedInId = loggedIn.getSession().getId();
        strategy.onAuthentication(google, loggedIn, new MockHttpServletResponse());
        assertThat(loggedIn.getSession().getId()).as("kept").isEqualTo(loggedInId);
    }

    private Optional<Filter> signInFilter() {
        return filters.getFilterChains().stream().flatMap(chain -> chain.getFilters().stream())
                .filter(OAuth2LoginAuthenticationFilter.class::isInstance).findFirst();
    }
}
