package se.eris.rrpg.remoterpg.security;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.service.Users;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * The user signed in with Google is read from the HTTP session, whatever campaign login the request is; a sign-in's
 * account is read the same way when signing in as after; a campaign login works while its participant may use it.
 */
class UserAccessTests {

    private final Users users = mock(Users.class);
    private final ParticipantRepository participants = mock(ParticipantRepository.class);
    private final UserAccess access = new UserAccess(users, participants);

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
        Users.Account account = UserAccess.accountOf(UserAccess.signIn(signedIn()).orElseThrow())
                .orElseThrow();

        assertThat(account).isEqualTo(Users.Account.google("42", "olle@example.com", true, "Olle"));
    }

    @Test
    void theCurrentUserIsTheSignedInOne() {
        AppUser olle = new AppUser("olle@example.com", "Olle", "Olle");
        when(users.signInOf(any())).thenReturn(new Users.SignIn(olle, Users.ServerRole.USER));

        assertThat(access.currentUserId(signedIn())).contains(olle.getId());
    }

    @Test
    void thereIsNoCurrentUserWithoutASignIn_orForABlockedOne() {
        assertThat(access.currentUserId(new MockHttpServletRequest())).isEmpty();
        when(users.signInOf(any())).thenReturn(new Users.SignIn(null, Users.ServerRole.BLOCKED));
        assertThat(access.currentUserId(signedIn())).isEmpty();
        assertThat(access.currentSignIn(signedIn())).isEmpty();
    }

    /** The user and their role come from one lookup, however much of them a request needs. */
    @Test
    void theCurrentSignInHasItsAccount_userAndRole_readOnce() {
        AppUser olle = new AppUser("olle@example.com", "Olle", "Olle");
        when(users.signInOf(any())).thenReturn(new Users.SignIn(olle, Users.ServerRole.ADMIN));

        UserAccess.SignedIn signedIn = access.currentSignIn(signedIn()).orElseThrow();

        assertThat(signedIn.account()).isEqualTo(Users.Account.google("42", "olle@example.com", true, "Olle"));
        assertThat(signedIn.user()).isSameAs(olle);
        assertThat(signedIn.role()).isEqualTo(Users.ServerRole.ADMIN);
        verify(users, times(1)).signInOf(any());
        verifyNoMoreInteractions(users);
    }

    @Nested
    class TheAccountOfASignIn {

        @Test
        void aGoogleSignInIsReadFromItsOpenIdClaims_asWhenItIsKeptWithARequest() {
            OidcIdToken token = new OidcIdToken("token", Instant.now(), Instant.now().plusSeconds(60),
                    Map.of("sub", "42", "email", "olle@example.com", "email_verified", true, "name", "Olle"));
            DefaultOidcUser google = new DefaultOidcUser(List.of(), token);

            Users.Account account = UserAccess.accountOf(SignInProvider.GOOGLE, google);

            assertThat(account).isEqualTo(Users.Account.google("42", "olle@example.com", true, "Olle"));
            assertThat(UserAccess.accountOf(new OAuth2AuthenticationToken(google, List.of(), "google")))
                    .contains(account);
        }

        @Test
        void aDiscordSignInIsNamedByItsGlobalName_orElseItsUsername() {
            DefaultOAuth2User named = new DefaultOAuth2User(List.of(), Map.of("id", "7", "email", "d@example.com",
                    "verified", true, "global_name", "Dee", "username", "dee99"), "id");
            DefaultOAuth2User unnamed = new DefaultOAuth2User(List.of(), Map.of("id", "8", "username", "dee99"),
                    "id");

            assertThat(UserAccess.accountOf(SignInProvider.DISCORD, named)).isEqualTo(
                    new Users.Account(SignInProvider.DISCORD, "7", "d@example.com", true, "Dee"));
            assertThat(UserAccess.accountOf(SignInProvider.DISCORD, unnamed)).isEqualTo(
                    new Users.Account(SignInProvider.DISCORD, "8", null, false, "dee99"));
        }

        /** The more lenient reading: a provider (or a session stored before) may give it as text. */
        @Test
        void anEmailIsVerifiedWhenTheProviderSaysTrue_asABooleanOrAsText() {
            DefaultOAuth2User asText = new DefaultOAuth2User(List.of(), Map.of("id", "7", "email", "d@example.com",
                    "verified", "true"), "id");
            DefaultOAuth2User no = new DefaultOAuth2User(List.of(), Map.of("id", "7", "email", "d@example.com",
                    "verified", "yes"), "id");

            assertThat(UserAccess.accountOf(SignInProvider.DISCORD, asText).emailVerified()).isTrue();
            assertThat(UserAccess.accountOf(SignInProvider.DISCORD, no).emailVerified()).isFalse();
        }

        @Test
        void aTelegramSignInHasNoEmail() {
            DefaultOAuth2User telegram = new DefaultOAuth2User(List.of(), Map.of("id", "5", "first_name", "Tess"),
                    "id");

            assertThat(UserAccess.accountOf(SignInProvider.TELEGRAM, telegram)).isEqualTo(
                    new Users.Account(SignInProvider.TELEGRAM, "5", null, false, "Tess"));
        }

        @Test
        void anythingButASignInOfAKnownProviderHasNoAccount() {
            DefaultOAuth2User someone = new DefaultOAuth2User(List.of(), Map.of("id", "5"), "id");

            assertThat(UserAccess.accountOf(new OAuth2AuthenticationToken(someone, List.of(), "github"))).isEmpty();
            assertThat(UserAccess.accountOf(null)).isEmpty();
        }
    }

    @Nested
    class AParticipantsLogin {

        private final Participant guest = new Participant(UUID.randomUUID(), "Guest", Role.PLAYER);
        private final Participant member = new Participant(UUID.randomUUID(), "Member", Role.PLAYER);
        private final UUID userId = UUID.randomUUID();

        AParticipantsLogin() {
            member.setUserId(userId);
            when(participants.findById(guest.getId())).thenReturn(Optional.of(guest));
            when(participants.findById(member.getId())).thenReturn(Optional.of(member));
        }

        @Test
        void worksWhileTheParticipantIsThere_aGuestOrAUserWhoIsNotBlocked() {
            assertThat(access.activeParticipant(guest.getId())).contains(guest);
            assertThat(access.activeParticipant(member.getId())).contains(member);
        }

        @Test
        void stopsWorkingOnceTheParticipantIsGone_orTheirUserBlocked() {
            assertThat(access.activeParticipant(UUID.randomUUID())).isEmpty();
            when(users.isBlocked(userId)).thenReturn(true);
            assertThat(access.activeParticipant(member.getId())).isEmpty();
        }
    }
}
