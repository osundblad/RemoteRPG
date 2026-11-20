package se.eris.rrpg.remoterpg.security;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.service.Users;

import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** Table projects belong to the user, by their id: the same whichever email they have now, or none. */
class GeneratorOwnerTests {

    private final UserAccess users = mock(UserAccess.class);
    private final GeneratorOwner owners = new GeneratorOwner(new RrpgAuthProperties(true, List.of()), users);

    private static MockHttpServletRequest signedIn() {
        DefaultOAuth2User google = new DefaultOAuth2User(List.of(), Map.of("sub", "123"), "sub");
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                new SecurityContextImpl(new OAuth2AuthenticationToken(google, List.of(), "google")));
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setSession(session);
        return request;
    }

    @Test
    void anApprovedUserOwnsByTheirId_withAnEmailOrWithout() {
        MockHttpServletRequest request = signedIn();
        when(users.roleOf(any())).thenReturn(Optional.of(Users.ServerRole.USER));
        AppUser withEmail = new AppUser("ann@example.com", "Ann", "Ann");
        when(users.currentUser(request)).thenReturn(Optional.of(withEmail));
        assertThat(owners.of(request)).isEqualTo("user:" + withEmail.getId());

        AppUser telegramOnly = new AppUser(null, "Tim", "Tim");
        when(users.currentUser(request)).thenReturn(Optional.of(telegramOnly));
        assertThat(owners.of(request)).isEqualTo("user:" + telegramOnly.getId());
    }

    @Test
    void nobodyOwnsWhileWaitingForApproval_orSignedOut() {
        MockHttpServletRequest request = signedIn();
        when(users.roleOf(any())).thenReturn(Optional.of(Users.ServerRole.PENDING));
        when(users.currentUser(request)).thenReturn(Optional.of(new AppUser("p@example.com", "P", "P")));
        assertThat(owners.of(request)).isNull();
        assertThat(owners.of(new MockHttpServletRequest())).isNull();
    }
}
