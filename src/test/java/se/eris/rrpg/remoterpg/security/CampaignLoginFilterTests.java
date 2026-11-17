package se.eris.rrpg.remoterpg.security;

import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class CampaignLoginFilterTests {

    private final RrpgAuthProperties auth = new RrpgAuthProperties(true, List.of("host@example.com"));

    private static OAuth2AuthenticationToken google(String email) {
        DefaultOAuth2User user = new DefaultOAuth2User(List.of(), Map.of("sub", "1", "email", email), "sub");
        return new OAuth2AuthenticationToken(user, user.getAuthorities(), "google");
    }

    @Test
    void aGoogleSignInIsKeptWhileItsEmailIsOnTheAllowlist() {
        assertThat(CampaignLoginFilter.stillAllowed(google("Host@Example.com"), auth)).isTrue();
    }

    @Test
    void aGoogleSignInIsDroppedOnceItsEmailIsOffTheAllowlist() {
        assertThat(CampaignLoginFilter.stillAllowed(google("former@example.com"), auth)).isFalse();
    }

    @Test
    void otherLoginsAreNotGoogleSignInsAndStay() {
        assertThat(CampaignLoginFilter.stillAllowed(null, auth)).isTrue();
        assertThat(CampaignLoginFilter.stillAllowed(
                UsernamePasswordAuthenticationToken.unauthenticated("someone", null), auth)).isTrue();
    }
}
