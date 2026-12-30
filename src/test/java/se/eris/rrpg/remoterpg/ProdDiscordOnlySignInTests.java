package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.security.oauth2.client.web.OAuth2LoginAuthenticationFilter;
import org.springframework.security.web.FilterChainProxy;
import org.springframework.test.context.ActiveProfiles;
import se.eris.rrpg.remoterpg.web.AuthController;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The production profile's sign-in gate with Discord alone: Google's client left "unset", as docker-compose.yaml passes
 * it when the env file has none. The app starts, offers Discord only, and has no Google client to send anybody to.
 */
@Tag(TestTags.SPRING)
@Tag(TestTags.DOCKER)
@Import(TestcontainersConfiguration.class)
@SpringBootTest(properties = {"GOOGLE_CLIENT_ID=unset", "GOOGLE_CLIENT_SECRET=unset",
        "DISCORD_CLIENT_ID=discord-test", "DISCORD_CLIENT_SECRET=discord-secret"})
@ActiveProfiles("prod")
class ProdDiscordOnlySignInTests {

    @Autowired
    ClientRegistrationRepository registrations;
    @Autowired
    AuthController auth;
    @Autowired
    FilterChainProxy filters;

    @Test
    void onlyDiscordIsSetUp() {
        assertThat(registrations.findByRegistrationId("discord").getClientId()).isEqualTo("discord-test");
        assertThat(registrations.findByRegistrationId("google")).isNull();
        assertThat(filters.getFilterChains()).flatExtracting(chain -> chain.getFilters())
                .hasAtLeastOneElementOfType(OAuth2LoginAuthenticationFilter.class);
    }

    @Test
    void theHomePageIsOfferedDiscordOnly() {
        var status = auth.status(new MockHttpServletRequest());

        assertThat(status.loginRequired()).isTrue();
        assertThat(status.providers()).containsExactly("DISCORD");
    }
}
