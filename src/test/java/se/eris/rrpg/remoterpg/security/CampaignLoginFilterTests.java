package se.eris.rrpg.remoterpg.security;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.service.Users;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** The roles a request gets from the Google sign-in are the user's roles now, not those it was signed in with. */
class CampaignLoginFilterTests {

    private final SessionLogin logins = mock(SessionLogin.class);
    private final ParticipantRepository participants = mock(ParticipantRepository.class);
    private final Users users = mock(Users.class);
    private final CampaignLoginFilter filter = new CampaignLoginFilter(logins, participants, new UserAccess(users));

    @AfterEach
    void clear() {
        SecurityContextHolder.clearContext();
    }

    /** A Google sign-in as kept in the HTTP session, with the host role it was given before user accounts. */
    private static OAuth2AuthenticationToken google() {
        DefaultOAuth2User user = new DefaultOAuth2User(
                List.of(new SimpleGrantedAuthority("OIDC_USER"), new SimpleGrantedAuthority("ROLE_GM_ALLOWED")),
                Map.of("sub", "1", "email", "someone@example.com", "email_verified", true), "sub");
        return new OAuth2AuthenticationToken(user, user.getAuthorities(), "google");
    }

    /** What the request is authenticated as, after the filter, with the sign-in in the session and maybe a login. */
    private Authentication filtered(Users.ServerRole role, ParticipantPrincipal login) throws Exception {
        when(users.roleOf(any())).thenReturn(role);
        when(logins.selected(any())).thenReturn(Optional.ofNullable(login));
        if (login != null) {
            when(participants.existsById(login.participantId())).thenReturn(true);
        }
        SecurityContextHolder.setContext(new SecurityContextImpl(google()));
        Authentication[] seen = new Authentication[1];
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/me");
        filter.doFilter(request, new MockHttpServletResponse(),
                (_, _) -> seen[0] = SecurityContextHolder.getContext().getAuthentication());
        return seen[0];
    }

    private static List<String> roles(Authentication authentication) {
        return authentication.getAuthorities().stream().map(GrantedAuthority::getAuthority)
                .filter(a -> a.startsWith("ROLE_")).toList();
    }

    @Test
    void aPendingUserLosesTheHostRoleTheSignInWasGiven() throws Exception {
        Authentication authentication = filtered(Users.ServerRole.PENDING, null);

        assertThat(authentication).isInstanceOf(OAuth2AuthenticationToken.class);
        assertThat(roles(authentication)).isEmpty();
        assertThat(authentication.getAuthorities()).extracting(GrantedAuthority::getAuthority).contains("OIDC_USER");
    }

    @Test
    void anApprovedUserMayHost() throws Exception {
        assertThat(roles(filtered(Users.ServerRole.USER, null))).containsExactly("ROLE_GM_ALLOWED");
    }

    @Test
    void aSuperadminHasEveryRole() throws Exception {
        assertThat(roles(filtered(Users.ServerRole.SUPERADMIN, null)))
                .containsExactly("ROLE_GM_ALLOWED", "ROLE_ADMIN", "ROLE_SUPERADMIN");
    }

    @Test
    void aBlockedUsersSignInIsDropped() throws Exception {
        assertThat(filtered(Users.ServerRole.BLOCKED, null)).isNull();
    }

    @Test
    void aCampaignLoginGetsTheUsersRolesToo() throws Exception {
        ParticipantPrincipal gm = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM);

        Authentication authentication = filtered(Users.ServerRole.ADMIN, gm);

        assertThat(authentication.getPrincipal()).isEqualTo(gm);
        assertThat(roles(authentication)).containsExactly("ROLE_GM", "ROLE_GM_ALLOWED", "ROLE_ADMIN");
    }
}
