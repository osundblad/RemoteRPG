package se.eris.rrpg.remoterpg.config;

import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import se.eris.rrpg.remoterpg.domain.SignInProvider;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** A plain OAuth2 sign-in is recorded under the provider its client is registered for, and only a known one. */
class SecurityConfigTests {

    @Test
    void theProviderIsTheOneOfTheClientsRegistration() {
        assertThat(SecurityConfig.providerOf("discord")).isEqualTo(SignInProvider.DISCORD);
        assertThat(SecurityConfig.providerOf("google")).isEqualTo(SignInProvider.GOOGLE);
    }

    @Test
    void aClientOfAnUnknownProviderSignsNobodyIn() {
        assertThatThrownBy(() -> SecurityConfig.providerOf("github"))
                .isInstanceOf(OAuth2AuthenticationException.class)
                .hasMessage("Signing in with github is not set up");
    }
}
