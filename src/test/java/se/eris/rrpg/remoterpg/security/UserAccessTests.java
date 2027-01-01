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
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.store.TestPlayState;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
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
            when(participants.findOutOfTrash(guest.getId(), guest.getSessionId())).thenReturn(Optional.of(guest));
            when(participants.findById(member.getId())).thenReturn(Optional.of(member));
            when(participants.findOutOfTrash(member.getId(), member.getSessionId())).thenReturn(Optional.of(member));
        }

        private static ParticipantPrincipal login(Participant participant) {
            return new ParticipantPrincipal(participant.getId(), participant.getSessionId(), participant.getRole());
        }

        @Test
        void worksWhileTheParticipantIsThere_aGuestOrAUserNotBlockedSinceItWasMade() {
            when(users.loginsOf(Set.of(userId))).thenReturn(Map.of(userId, new Users.LoginsOf(2, Set.of())));

            assertThat(access.activeParticipant(login(guest), UserAccess.KeptWith.GUEST)).contains(guest);
            assertThat(access.activeParticipant(login(member), new UserAccess.KeptWith(userId, 2))).contains(member);
            assertThat(access.participantNow(member.getId())).contains(new UserAccess.ParticipantNow(member, 2));
            assertThat(access.participantNow(guest.getId())).contains(new UserAccess.ParticipantNow(guest, null));
        }

        /** Looked up in the campaign the login names, whoever's place its id is in another. */
        @Test
        void ofAnotherCampaignThanItsPlacesWorksNowhere() {
            GameSession theirs = new GameSession("Theirs", "THEIRS");
            GameSession mine = new GameSession("Mine", "MINE");
            Participant master = new Participant(theirs.getId(), "Master", Role.GM);
            Participant player = new Participant(mine.getId(), "Player", Role.PLAYER);
            TestPlayState play = new TestPlayState().campaign(theirs.getId(), theirs, master)
                    .campaign(mine.getId(), mine, player);
            UserAccess access = new UserAccess(users, new ParticipantRepository(play.state()));

            assertThat(access.activeParticipant(login(master), UserAccess.KeptWith.GUEST))
                    .map(Participant::getId).contains(master.getId());
            assertThat(access.activeParticipant(new ParticipantPrincipal(master.getId(), mine.getId(), Role.GM),
                    UserAccess.KeptWith.GUEST)).isEmpty();
            assertThat(access.activeParticipant(new ParticipantPrincipal(player.getId(), theirs.getId(), Role.PLAYER),
                    UserAccess.KeptWith.GUEST)).isEmpty();
        }

        @Test
        void stopsWorkingOnceTheParticipantIsGone_orTheirUserBlocked_alsoOnceLetBackIn() {
            assertThat(access.activeParticipant(new ParticipantPrincipal(UUID.randomUUID(), guest.getSessionId(),
                    Role.PLAYER), UserAccess.KeptWith.GUEST)).isEmpty();
            when(users.loginsOf(Set.of(userId))).thenReturn(Map.of(userId,
                    new Users.LoginsOf(Users.NEVER_COUNTS, Set.of())));
            assertThat(access.activeParticipant(login(member), new UserAccess.KeptWith(userId, 1))).isEmpty();
            assertThat(access.participantNow(member.getId())).hasValueSatisfying(now -> {
                assertThat(now.blocked()).isTrue();
                assertThat(now.counts(new UserAccess.KeptWith(userId, Users.NEVER_COUNTS))).isFalse();
            });

            when(users.loginsOf(Set.of(userId))).thenReturn(Map.of(userId, new Users.LoginsOf(2, Set.of())));
            assertThat(access.activeParticipant(login(member), new UserAccess.KeptWith(userId, 1)))
                    .as("made before the last block").isEmpty();
        }

        /** A login made with a way to sign in works while the user still has it; one that says nothing of it, on. */
        @Test
        void stopsWorkingOnceTheWayToSignInItWasMadeWithIsRemoved() {
            UUID left = UUID.randomUUID();
            UUID removed = UUID.randomUUID();
            when(users.loginsOf(any())).thenReturn(Map.of(userId, new Users.LoginsOf(0, Set.of(left))));
            when(participants.findCommitted(any())).thenReturn(Map.of(member.getId(), member));

            for (UserAccess.KeptWith works : List.of(new UserAccess.KeptWith(userId, 0, left),
                    new UserAccess.KeptWith(userId, 0))) {
                assertThat(access.activeParticipant(login(member), works)).contains(member);
                assertThat(access.working(Map.of(member.getId(), works))).containsExactly(member.getId());
            }
            UserAccess.KeptWith ended = new UserAccess.KeptWith(userId, 0, removed);
            assertThat(access.activeParticipant(login(member), ended)).isEmpty();
            assertThat(access.working(Map.of(member.getId(), ended))).isEmpty();
        }

        /**
         * A login works only while the place is still the user's it was when the login was made: one made while it was
         * a guest's stops once a user has taken it over, and one of a user's place once it is a guest's again or
         * another user's; checked one by one and together.
         */
        @Test
        void stopsWorkingOnceThePlaceIsSomebodyElses() {
            UUID other = UUID.randomUUID();
            when(users.loginsOf(any())).thenReturn(Map.of(userId, new Users.LoginsOf(0, Set.of()), other,
                    new Users.LoginsOf(0, Set.of())));
            guest.setUserId(other); // taken over

            assertThat(access.activeParticipant(login(guest), UserAccess.KeptWith.GUEST)).as("made as a guest's")
                    .isEmpty();
            assertThat(access.activeParticipant(login(guest), new UserAccess.KeptWith(other, 0))).contains(guest);
            assertThat(access.activeParticipant(login(member), new UserAccess.KeptWith(other, 0)))
                    .as("another user's").isEmpty();
            member.setUserId(null); // a guest's again
            assertThat(access.activeParticipant(login(member), new UserAccess.KeptWith(userId, 0))).isEmpty();
            assertThat(access.activeParticipant(login(member), UserAccess.KeptWith.GUEST)).contains(member);
            when(participants.findCommitted(any())).thenReturn(Map.of(guest.getId(), guest, member.getId(), member));
            assertThat(access.working(Map.of(guest.getId(), UserAccess.KeptWith.GUEST, member.getId(),
                    new UserAccess.KeptWith(userId, 0)))).isEmpty();
            assertThat(access.working(Map.of(guest.getId(), new UserAccess.KeptWith(other, 0), member.getId(),
                    UserAccess.KeptWith.GUEST))).containsExactlyInAnyOrder(guest.getId(), member.getId());
        }

        /**
         * A login of a place made now is kept with the place's user and how many times they have been blocked, as
         * committed now; with a guest's place's otherwise, and for a place that is no more.
         */
        @Test
        void aLoginMadeNowIsKeptWithThePlacesUserAndTheirCountNow() {
            when(participants.findCommitted(Set.of(member.getId()))).thenReturn(Map.of(member.getId(), member));
            when(participants.findCommitted(Set.of(guest.getId()))).thenReturn(Map.of(guest.getId(), guest));
            when(users.timesBlocked(Set.of(userId))).thenReturn(Map.of(userId, 3));

            assertThat(access.keptWithFor(member.getId())).isEqualTo(new UserAccess.KeptWith(userId, 3));
            assertThat(access.keptWithFor(guest.getId())).isEqualTo(UserAccess.KeptWith.GUEST);
            assertThat(access.keptWithFor(UUID.randomUUID())).isEqualTo(UserAccess.KeptWith.GUEST);
        }

        /** The browser's logins that still work, checked together: those of guests, and of users not blocked since. */
        @Test
        void ofTheBrowsersLoginsThoseThatStillWork() {
            Participant earlier = new Participant(UUID.randomUUID(), "Member again", Role.PLAYER);
            earlier.setUserId(userId);
            UUID gone = UUID.randomUUID();
            when(participants.findCommitted(any())).thenReturn(Map.of(guest.getId(), guest, member.getId(), member,
                    earlier.getId(), earlier));
            when(users.loginsOf(Set.of(userId))).thenReturn(Map.of(userId, new Users.LoginsOf(2, Set.of())));

            assertThat(access.working(Map.of(guest.getId(), UserAccess.KeptWith.GUEST, member.getId(),
                    new UserAccess.KeptWith(userId, 2), earlier.getId(), new UserAccess.KeptWith(userId, 1), gone,
                    UserAccess.KeptWith.GUEST))).containsExactlyInAnyOrder(guest.getId(), member.getId());
        }
    }
}
