package se.eris.rrpg.remoterpg.security;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.service.Users;

import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** The user signed in with Google is read from the HTTP session, whatever campaign login the request is. */
class UserAccessTests {

    private final Users users = mock(Users.class);
    private final UserAccess access = new UserAccess(users);

    private static MockHttpServletRequest signedIn() {
        DefaultOAuth2User google = new DefaultOAuth2User(List.of(),
                Map.of("sub", "42", "email", "olle@example.com", "email_verified", true, "name", "Olle"), "sub");
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                new SecurityContextImpl(new OAuth2AuthenticationToken(google, List.of(), "google")));
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setSession(session);
        return request;
    }

    @Test
    void readsTheGoogleAccountOfTheSignIn() {
        Users.GoogleAccount account = UserAccess.accountOf(UserAccess.googleSignIn(signedIn()).orElseThrow())
                .orElseThrow();

        assertThat(account).isEqualTo(new Users.GoogleAccount("42", "olle@example.com", true, "Olle"));
    }

    @Test
    void theCurrentUserIsTheSignedInOne() {
        AppUser olle = new AppUser("42", "olle@example.com", "Olle");
        when(users.userOf(any())).thenReturn(Optional.of(olle));

        assertThat(access.currentUserId(signedIn())).contains(olle.getId());
    }

    @Test
    void thereIsNoCurrentUserWithoutASignIn_orForABlockedOne() {
        assertThat(access.currentUserId(new MockHttpServletRequest())).isEmpty();
        when(users.userOf(any())).thenReturn(Optional.empty());
        assertThat(access.currentUserId(signedIn())).isEmpty();
    }
}
