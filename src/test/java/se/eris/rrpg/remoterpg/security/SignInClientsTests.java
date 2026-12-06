package se.eris.rrpg.remoterpg.security;

import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.client.registration.ClientRegistration;
import org.springframework.security.oauth2.core.AuthorizationGrantType;
import se.eris.rrpg.remoterpg.domain.SignInProvider;

import java.util.LinkedHashMap;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** Which OAuth2 clients count as set up, and the ways to sign in they give. */
class SignInClientsTests {

    private static ClientRegistration client(String id, String clientId) {
        return ClientRegistration.withRegistrationId(id)
                .clientId(clientId)
                .authorizationGrantType(AuthorizationGrantType.AUTHORIZATION_CODE)
                .redirectUri("{baseUrl}/login/oauth2/code/{registrationId}")
                .authorizationUri("https://example.com/authorize")
                .tokenUri("https://example.com/token")
                .build();
    }

    @Test
    void offersTheClientsSetUp_inTheHomePagesOrder() {
        Map<String, ClientRegistration> both = new LinkedHashMap<>();
        both.put("discord", client("discord", "discord-id"));
        both.put("google", client("google", "google-id"));

        SignInClients clients = new SignInClients(both);

        assertThat(clients.any()).isTrue();
        assertThat(clients.providers()).containsExactly(SignInProvider.GOOGLE, SignInProvider.DISCORD);
        assertThat(clients.findByRegistrationId("google").getClientId()).isEqualTo("google-id");
    }

    @Test
    void leavesOutAClientNotSetUp() {
        SignInClients clients = new SignInClients(Map.of("google", client("google", SignInClients.UNSET),
                "discord", client("discord", "discord-id")));

        assertThat(clients.providers()).containsExactly(SignInProvider.DISCORD);
        assertThat(clients.findByRegistrationId("google")).isNull();
    }

    @Test
    void hasNoneWithoutProperties_orWithOnlyClientsNotSetUp() {
        assertThat(SignInClients.of(null).any()).isFalse();
        assertThat(new SignInClients(Map.of("discord", client("discord", SignInClients.UNSET))).any()).isFalse();
    }

    @Test
    void offersNoWayForAClientOfAnUnknownProvider() {
        SignInClients clients = new SignInClients(Map.of("github", client("github", "github-id")));

        assertThat(clients.any()).isTrue();
        assertThat(clients.providers()).isEmpty();
    }
}
