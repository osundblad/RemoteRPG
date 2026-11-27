package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.oauth2.client.registration.ClientRegistration;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.test.context.ActiveProfiles;
import se.eris.rrpg.remoterpg.web.AuthController;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The production profile's sign-in setup loads (Google, and Discord once its client is set), and the home page is
 * told which ways to sign in there are. Telegram is left out when no bot token is set.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(properties = {"GOOGLE_CLIENT_ID=google-test", "GOOGLE_CLIENT_SECRET=google-secret",
        "DISCORD_CLIENT_ID=discord-test", "DISCORD_CLIENT_SECRET=discord-secret"})
@ActiveProfiles("prod")
class ProdSignInConfigTests {

    @Autowired
    ClientRegistrationRepository registrations;
    @Autowired
    AuthController auth;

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
}
