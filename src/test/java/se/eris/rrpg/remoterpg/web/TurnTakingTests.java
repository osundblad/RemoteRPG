package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** Reading takes no turn of its campaign; a change takes it once its body is read, an upload once it has arrived. */
class TurnTakingTests {

    @ParameterizedTest
    @CsvSource({"GET, application/json, NONE", "HEAD, , NONE", "OPTIONS, , NONE",
            "GET, multipart/form-data; boundary=x, NONE",
            "PUT, application/json, ONCE_THE_BODY_IS_READ", "POST, , ONCE_THE_BODY_IS_READ",
            "DELETE, , ONCE_THE_BODY_IS_READ", "PATCH, application/x-www-form-urlencoded, ONCE_THE_BODY_IS_READ",
            "POST, multipart/form-data; boundary=x, ONCE_UPLOADED", "PUT, Multipart/Form-Data, ONCE_UPLOADED"})
    void theTurnIsTakenAsTheRequestSays(String method, String contentType, TurnTaking taking) {
        MockHttpServletRequest request = new MockHttpServletRequest(method, "/api/sessions/x/name");
        request.setContentType(contentType);

        assertThat(TurnTaking.of(request)).isEqualTo(taking);
    }

    /**
     * A change waits for its campaign's turn only when it may change the campaign: its login is the campaign's, or the
     * browser is signed in (an admin, or the owner, acts on campaigns they are not logged in to).
     */
    @Test
    void onlyARequestThatMayChangeTheCampaignTakesItsTurn() {
        UUID campaign = UUID.randomUUID();
        MockHttpServletRequest own = new MockHttpServletRequest("PUT", "/api/sessions/" + campaign + "/name");
        own.setUserPrincipal(new ParticipantPrincipal(UUID.randomUUID(), campaign, Role.PLAYER));
        MockHttpServletRequest others = new MockHttpServletRequest("PUT", "/api/sessions/" + campaign + "/name");
        others.setUserPrincipal(new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM));
        MockHttpServletRequest signedIn = new MockHttpServletRequest("PUT", "/api/sessions/" + campaign + "/name");
        signedIn.getSession(true).setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                new SecurityContextImpl(new OAuth2AuthenticationToken(new DefaultOAuth2User(List.of(),
                        Map.of("sub", "1"), "sub"), List.of(), "google")));

        assertThat(TurnTaking.mayChange(own, campaign)).isTrue();
        assertThat(TurnTaking.mayChange(others, campaign)).isFalse();
        assertThat(TurnTaking.mayChange(new MockHttpServletRequest("PUT", "/"), campaign)).isFalse();
        assertThat(TurnTaking.mayChange(signedIn, campaign)).isTrue();
    }
}
