package se.eris.rrpg.remoterpg.security;

import jakarta.servlet.http.HttpSession;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.core.serializer.support.SerializationFailedException;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/** A browser's campaign logins, kept in its HTTP session. */
class SessionLoginTests {

    private final UserAccess access = mock(UserAccess.class);
    private final ParticipantSockets sockets = mock(ParticipantSockets.class);
    private final SessionLogin logins = new SessionLogin(access, sockets);
    private final MockHttpServletRequest request = new MockHttpServletRequest();

    SessionLoginTests() {
        // Every login works but those kept while their user was blocked; a place is a guest's unless a test says
        when(access.working(any())).thenAnswer(call -> call.<Map<UUID, UserAccess.KeptWith>>getArgument(0)
                .entrySet().stream()
                .filter(login -> login.getValue().timesBlocked() != Users.NEVER_COUNTS)
                .map(Map.Entry::getKey)
                .collect(Collectors.toSet()));
        when(access.keptWithFor(any())).thenReturn(UserAccess.KeptWith.GUEST);
    }

    private static ParticipantPrincipal login() {
        return new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.PLAYER);
    }

    /**
     * Leaving the browser's last campaign does not sign it out: the HTTP session, with the sign-in in it, stays. Only
     * signing out ends it.
     */
    @Test
    void loggingOutOfTheLastCampaignKeepsTheSignIn() {
        ParticipantPrincipal only = login();
        logins.login(only, request);
        MockHttpSession session = (MockHttpSession) request.getSession(false);
        DefaultOAuth2User google = new DefaultOAuth2User(List.of(), Map.of("sub", "1"), "sub");
        SecurityContextImpl signIn = new SecurityContextImpl(new OAuth2AuthenticationToken(google, List.of(),
                "google"));
        session.setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY, signIn);

        logins.logout(only.participantId(), request);

        assertThat(session.isInvalid()).isFalse();
        assertThat(session.getAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY))
                .isSameAs(signIn);
        assertThat(logins.all(request)).isEmpty();
        assertThat(logins.selected(request)).isEmpty();
    }

    @Test
    void loggingOutOfOneCampaignKeepsTheOthers_theLatestFirst() {
        ParticipantPrincipal first = login();
        ParticipantPrincipal second = login();
        ParticipantPrincipal third = login();
        logins.login(first, request);
        logins.login(second, request);
        logins.login(third, request);

        logins.logout(second.participantId(), request);

        assertThat(logins.all(request)).containsExactly(third, first);
        assertThat(logins.selected(request).map(SessionLogin.Kept::login)).contains(third);
    }

    /**
     * A browser keeps twenty logins: one more ends the oldest, whose connections close, a superadmin's switch as any
     * other. The other logins, and one made again, keep theirs.
     */
    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void oneLoginMoreThanABrowserKeeps_endsTheOldestWithItsConnections(boolean visiting) {
        ParticipantPrincipal oldest = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM, false,
                visiting);
        logins.login(oldest, request);
        List<ParticipantPrincipal> later = IntStream.range(0, 19).mapToObj(_ -> login()).toList();
        later.forEach(login -> logins.login(login, request));
        logins.login(later.getLast(), request);
        verifyNoInteractions(sockets);

        ParticipantPrincipal latest = login();
        logins.login(latest, request);

        assertThat(logins.keptWith(request, oldest.participantId())).as("the oldest").isEmpty();
        assertThat(Stream.concat(later.stream(), Stream.of(latest)))
                .allSatisfy(login -> assertThat(logins.keptWith(request, login.participantId())).isPresent());
        verify(sockets).closeLogin(request.getSession().getId(), oldest.participantId());
        verifyNoMoreInteractions(sockets);
    }

    /**
     * An oldest login that no longer works, by the request's own copy of the session, closes this browser's
     * connections as the place too: the session may hold a newer login of it by now, which ends as well. Whether it
     * works is not asked, so a database that fails then leaves none open.
     */
    @Test
    void anOldestLoginThatNoLongerWorks_closesThisBrowsersConnectionsWithoutAskingTheDatabase() {
        ParticipantPrincipal oldest = login();
        logins.login(oldest, request, new UserAccess.KeptWith(null, Users.NEVER_COUNTS));
        doThrow(new IllegalStateException("The database is away")).when(access).working(any());

        IntStream.range(0, 20).forEach(_ -> logins.login(login(), request));

        assertThat(logins.keptWith(request, oldest.participantId())).as("the login has ended").isEmpty();
        verify(sockets).closeLogin(request.getSession().getId(), oldest.participantId());
        verifyNoMoreInteractions(sockets);
    }

    /** Logging out closes this browser's connections as the participant, and only once the session is saved. */
    @Test
    void loggingOutClosesTheLoginsConnectionsOnceTheSessionIsSaved() throws Exception {
        ParticipantPrincipal place = login();
        logins.login(place, request);

        new AfterSessionSaved().doFilter(request, new MockHttpServletResponse(), (_, _) -> {
            logins.logout(place.participantId(), request);
            verifyNoInteractions(sockets);
        });

        verify(sockets).closeLogin(request.getSession().getId(), place.participantId());
        verifyNoMoreInteractions(sockets);
    }

    /** Signing out ends the session first; when that fails, the connections close all the same. */
    @Test
    void signingOutClosesTheBrowsersConnections_alsoWhenTheSessionCannotBeEnded() {
        String browser = request.getSession(true).getId();
        logins.signOut(request);
        assertThat(request.getSession(false)).isNull();
        verify(sockets).closeBrowser(browser);
        logins.signOut(request); // nobody there any more
        verifyNoMoreInteractions(sockets);

        MockHttpSession stuck = new MockHttpSession() {
            @Override
            public void invalidate() {
                throw new IllegalStateException("The database is away");
            }
        };
        request.setSession(stuck);
        assertThatThrownBy(() -> logins.signOut(request)).isInstanceOf(IllegalStateException.class);
        verify(sockets).closeBrowser(stuck.getId());
    }

    /** The session named by the browser's cookie has run out: what was opened with it closes all the same. */
    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void leavingABrowserWhoseSessionIsGoneClosesTheConnectionsOpenedWithIt(boolean signingOut) {
        request.setRequestedSessionId("ran-out");

        assertThat(signingOut ? logins.signOut(request) : logins.logout(request)).isTrue();

        verify(sockets).closeBrowser("ran-out");
        verifyNoMoreInteractions(sockets);
    }

    /** A first login moves the browser to a new session: what was opened with the one before closes, once it is saved. */
    @Test
    void aFirstLoginClosesWhatWasOpenedWithTheSessionBefore() throws Exception {
        String before = request.getSession(true).getId();

        new AfterSessionSaved().doFilter(request, new MockHttpServletResponse(), (_, _) -> {
            logins.login(login(), request);
            verifyNoInteractions(sockets);
        });

        assertThat(request.getSession().getId()).isNotEqualTo(before);
        verify(sockets).closeBrowser(before);
        verifyNoMoreInteractions(sockets);
    }

    /**
     * Each login is kept with how many times its user had been blocked when it was made, and the browser's logins are
     * only those that still work (see UserAccess): a blocked user's are left out, and passed over for a request that
     * names none. The login a request names is the filter's to check.
     */
    @Test
    void eachLoginIsKeptWithItsUsersTimesBlocked_andOnlyThoseThatStillWorkAreListed() {
        ParticipantPrincipal works = login();
        ParticipantPrincipal blocked = login();
        when(access.keptWithFor(works.participantId())).thenReturn(new UserAccess.KeptWith(UUID.randomUUID(), 2));
        when(access.keptWithFor(blocked.participantId()))
                .thenReturn(new UserAccess.KeptWith(UUID.randomUUID(), Users.NEVER_COUNTS));
        logins.login(works, request);
        logins.login(blocked, request);

        assertThat(logins.all(request)).containsExactly(works);
        // Named by none, the latest that works
        assertThat(logins.selected(request)).hasValueSatisfying(kept -> {
            assertThat(kept.login()).isEqualTo(works);
            assertThat(kept.timesBlocked()).isEqualTo(2);
        });
        request.addHeader("X-Participant-Id", blocked.participantId().toString());
        assertThat(logins.selected(request).map(SessionLogin.Kept::timesBlocked)).contains(Users.NEVER_COUNTS);
    }

    /**
     * A login of a superadmin's switch to a campaign works only while a superadmin is signed in on the browser, and is
     * passed over for a request that names none.
     */
    @Test
    void aSwitchsLoginIsListedOnlyWhileASuperadminIsSignedIn() {
        ParticipantPrincipal own = login();
        ParticipantPrincipal visit = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM, false,
                true);
        when(access.workingInTrash(any())).thenAnswer(call -> call.<Map<UUID, UserAccess.KeptWith>>getArgument(0)
                .keySet());
        logins.login(own, request);
        logins.login(visit, request);

        assertThat(logins.all(request)).containsExactly(own);
        assertThat(logins.inTrash(request)).containsExactly(own);
        assertThat(logins.selected(request).map(SessionLogin.Kept::login)).contains(own);

        when(access.superadmin(request)).thenReturn(true);
        assertThat(logins.all(request)).containsExactly(visit, own);
        assertThat(logins.inTrash(request)).containsExactly(visit, own);
        assertThat(logins.selected(request).map(SessionLogin.Kept::login)).contains(visit);
    }

    /**
     * A superadmin's switch made before switches were marked for sure says nothing of being one. While a superadmin
     * is signed in on the browser, such a login as a guest's game master counts as a switch (and so ends when anybody
     * signs in there, and does nothing that is the guest's own); without one, it is the guest's own, as it was. A
     * login kept now, a player's, an entered-as-player one and a user's place are what they say.
     */
    @Test
    void aGuestGameMastersLoginFromBeforeSwitchesWereMarkedIsASwitchForASuperadmin() {
        ParticipantPrincipal unmarked = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM);
        ParticipantPrincipal player = login();
        ParticipantPrincipal usersPlace = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM);
        ParticipantPrincipal markedOwn = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM);
        MockHttpSession session = new MockHttpSession();
        request.setSession(session);
        session.setAttribute(SessionLogin.PREFIX + unmarked.participantId(),
                new SessionLogin.Kept(unmarked, 4, 0, null, null));
        session.setAttribute(SessionLogin.PREFIX + player.participantId(),
                new SessionLogin.Kept(player, 3, 0, null, null));
        session.setAttribute(SessionLogin.PREFIX + usersPlace.participantId(),
                new SessionLogin.Kept(usersPlace, 2, 0, UUID.randomUUID(), null));
        session.setAttribute(SessionLogin.PREFIX + markedOwn.participantId(),
                new SessionLogin.Kept(markedOwn, 1, 0, null));

        assertThat(logins.all(request)).extracting(ParticipantPrincipal::visiting)
                .containsExactly(false, false, false, false);

        when(access.superadmin(request)).thenReturn(true);
        assertThat(logins.all(request)).extracting(ParticipantPrincipal::visiting)
                .containsExactly(true, false, false, false);
        request.addHeader("X-Participant-Id", unmarked.participantId().toString());
        assertThat(logins.selected(request).map(SessionLogin.Kept::login).map(ParticipantPrincipal::visiting))
                .contains(true);
        assertThat(logins.endVisits(request)).isTrue();
        assertThat(logins.keptWith(request, unmarked.participantId())).isEmpty();
        assertThat(logins.keptWith(request, usersPlace.participantId())).as("no switch's").isPresent();
        assertThat(logins.keptWith(request, markedOwn.participantId())).as("no switch's").isPresent();
    }

    /** A login kept now says for sure whether a switch made it, so it is what it says whoever is signed in. */
    @Test
    void aLoginKeptNowIsMarked() {
        ParticipantPrincipal own = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM);
        logins.login(own, request);
        when(access.superadmin(request)).thenReturn(true);

        assertThat(logins.all(request)).containsExactly(own);
        assertThat(logins.selected(request).map(SessionLogin.Kept::visitMarked)).contains(true);
    }

    /**
     * Whose place the browser's login of a participant was when it was made, and how many times that user had been
     * blocked then, as kept: what a request let in with it was let in with; nothing for a participant the browser has
     * no login of.
     */
    @Test
    void whatALoginWasMadeWithIsAsKept() {
        ParticipantPrincipal works = login();
        UserAccess.KeptWith made = new UserAccess.KeptWith(UUID.randomUUID(), 2);
        when(access.keptWithFor(works.participantId())).thenReturn(made);
        assertThat(logins.keptWith(request, works.participantId())).isEmpty();

        logins.login(works, request);
        logins.login(login(), request);

        assertThat(logins.keptWith(request, works.participantId())).contains(made);
        assertThat(logins.keptWith(request, UUID.randomUUID())).isEmpty();
    }

    /**
     * A login made by a request let in by something the browser holds keeps what that was made with, not the place as
     * it is when the login is kept (the user may have been blocked and let back in meanwhile, or the place taken over).
     */
    @Test
    void aLoginKeepsWhatItsRequestWasLetInWith() {
        ParticipantPrincipal entered = login();
        UUID user = UUID.randomUUID();
        when(access.keptWithFor(entered.participantId())).thenReturn(new UserAccess.KeptWith(user, 4));

        logins.login(entered, request, new UserAccess.KeptWith(null, 3));

        assertThat(logins.keptWith(request, entered.participantId())).contains(new UserAccess.KeptWith(null, 3));
        verify(access, never()).keptWithFor(entered.participantId());
    }

    /** Not for the latest one: a tab that names a login is never taken for another's. */
    @Test
    void aNameThatCannotBeDecodedIsALoginTheBrowserLacks() {
        ParticipantPrincipal only = login();
        logins.login(only, request);

        request.setQueryString("participant=%zz");
        assertThat(logins.selected(request)).isEmpty();

        request.setQueryString("participant=" + only.participantId());
        assertThat(logins.selected(request)).isPresent();
    }

    /** A browser without logins asks nobody which of them work. */
    @Test
    void aBrowserWithoutLoginsHasNone() {
        assertThat(logins.all(request)).isEmpty();
        request.getSession(true);
        assertThat(logins.all(request)).isEmpty();
        verifyNoInteractions(access);
    }

    /**
     * A session with a login is kept 12 hours while unused, though one without (a sign-in under way, which anybody
     * can start) is kept for as long as the server's setting says, 30 minutes.
     */
    @Test
    void aSessionWithALoginIsKeptTwelveHours() {
        request.getSession(true).setMaxInactiveInterval(30 * 60);

        logins.login(login(), request);

        assertThat(request.getSession().getMaxInactiveInterval()).isEqualTo(12 * 60 * 60);
        MockHttpServletRequest signingIn = new MockHttpServletRequest();
        SessionLogin.prepareForLogin(signingIn);
        assertThat(signingIn.getSession().getMaxInactiveInterval()).isEqualTo(12 * 60 * 60);
    }

    /**
     * Against session fixation, a browser with a session before its first login is moved to a new one; once logged
     * in, it keeps its session (what another tab's request that read the session before changes would be lost).
     */
    @Test
    void theBrowserIsMovedToANewSessionAtTheFirstLoginOnly() {
        request.getSession(true).setAttribute("before", "anything");
        String before = request.getSession().getId();

        logins.login(login(), request);
        String loggedIn = request.getSession().getId();
        logins.login(login(), request);

        assertThat(loggedIn).isNotEqualTo(before);
        assertThat(request.getSession().getId()).isEqualTo(loggedIn);
    }

    /** A request that gets the session, one that is there already, where it asked for a new one. */
    private static MockHttpServletRequest given(MockHttpSession there) {
        MockHttpSession before = new MockHttpSession();
        there.setNew(false);
        return new MockHttpServletRequest() {
            @Override
            public HttpSession getSession(boolean create) {
                return before.isInvalid() ? there : before;
            }
        };
    }

    /**
     * Should what makes the sessions ever hand out one that is there already, the login or sign-in is refused, and
     * that session ends.
     */
    @Test
    void aSessionThatIsNotNewIsRefused_andEnds() {
        MockHttpSession atALogin = new MockHttpSession();
        MockHttpSession atASignIn = new MockHttpSession();

        assertThatThrownBy(() -> SessionLogin.prepareForLogin(given(atALogin)))
                .isInstanceOf(IllegalStateException.class)
                .hasMessage("The browser could not be moved to a new session");
        assertThatThrownBy(() -> SessionLogin.prepareForSignIn(given(atASignIn)))
                .isInstanceOf(IllegalStateException.class)
                .hasMessage("The browser could not be moved to a new session");

        assertThat(atALogin.isInvalid()).as("the session handed out at the login has ended").isTrue();
        assertThat(atASignIn.isInvalid()).as("the session handed out at the sign-in has ended").isTrue();
    }

    /**
     * A sign-in moves the browser to a new session every time, also when somebody is signed in there already or it
     * holds logins: an id from before, which whoever used the browser then may have kept, does not hold the next
     * sign-in.
     */
    @Test
    void aSignInMovesTheBrowserToANewSessionEveryTime() {
        request.getSession(true).setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                new SecurityContextImpl());
        logins.login(login(), request);
        String before = request.getSession().getId();

        SessionLogin.prepareForSignIn(request);
        String signedIn = request.getSession().getId();
        SessionLogin.prepareForSignIn(request);

        assertThat(signedIn).isNotEqualTo(before);
        assertThat(request.getSession().getId()).isNotEqualTo(signedIn);
        assertThat(request.getSession().getAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY))
                .as("what the session before held").isNotNull();
        assertThat(logins.all(request)).as("the logins too").isNotEmpty();
        assertThat(request.getSession().getMaxInactiveInterval()).isEqualTo(12 * 60 * 60);
        MockHttpServletRequest first = new MockHttpServletRequest();
        SessionLogin.prepareForSignIn(first);
        assertThat(first.getSession(false)).as("a session made for the first").isNotNull();
    }

    /** The session before ends: what a request of it under way saves as it ends then writes nothing back. */
    @Test
    void aSignInEndsTheSessionBefore() {
        MockHttpSession before = (MockHttpSession) request.getSession(true);
        before.setAttribute("kept", "a value");

        SessionLogin.prepareForSignIn(request);

        assertThat(before.isInvalid()).isTrue();
        assertThat(request.getSession().getAttribute("kept")).isEqualTo("a value");
    }

    /** An attribute the app can no longer read is left behind, rather than the sign-in failing. */
    @Test
    void aSignInLeavesBehindAnAttributeThatCannotBeRead() {
        MockHttpSession before = new MockHttpSession() {
            @Override
            public Object getAttribute(String name) {
                if (name.equals("dropped")) {
                    throw new SerializationFailedException("a class this version does not have");
                }
                return super.getAttribute(name);
            }
        };
        before.setAttribute("kept", "a value");
        before.setAttribute("dropped", "anything");
        request.setSession(before);

        SessionLogin.prepareForSignIn(request);

        assertThat(before.isInvalid()).isTrue();
        assertThat(request.getSession().getAttribute("kept")).isEqualTo("a value");
        assertThat(request.getSession().getAttribute("dropped")).isNull();
    }

    @Test
    void aSessionSignedInKeepsItsIdAtItsFirstLogin() {
        request.getSession(true).setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                new SecurityContextImpl());
        String signedIn = request.getSession().getId();

        logins.login(login(), request);

        assertThat(request.getSession().getId()).isEqualTo(signedIn);
    }

    /** Each login is an attribute of its own, so that two requests logging in at once each write only their own. */
    @Test
    void eachLoginIsAnAttributeOfItsOwn() {
        ParticipantPrincipal first = login();
        ParticipantPrincipal second = login();

        logins.login(first, request);
        logins.login(second, request);

        assertThat(Collections.list(request.getSession().getAttributeNames()))
                .containsExactlyInAnyOrder(SessionLogin.PREFIX + first.participantId(),
                        SessionLogin.PREFIX + second.participantId());
    }

    @Test
    void theLatestLoginsAreKept() {
        List<ParticipantPrincipal> made = new ArrayList<>();
        for (int i = 0; i < 25; i++) {
            ParticipantPrincipal next = login();
            made.add(next);
            logins.login(next, request);
        }

        assertThat(logins.all(request)).containsExactlyElementsOf(made.reversed().subList(0, 20));
    }
}
