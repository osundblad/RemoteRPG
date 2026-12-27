package se.eris.rrpg.remoterpg.security;

import jakarta.servlet.ServletException;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.InOrder;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.TransientDataAccessResourceException;
import org.springframework.jdbc.core.JdbcOperations;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.session.MapSession;
import org.springframework.session.Session;
import org.springframework.session.SessionRepository;
import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.session.web.http.SessionRepositoryFilter;
import org.springframework.transaction.support.TransactionOperations;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.sql.SQLTransientConnectionException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.Base64;
import java.util.Locale;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Predicate;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * A sign-in, and a browser's first campaign login, move the browser to a new session in the database
 * ({@link SessionLogin#prepareForSignIn}, {@link SessionLogin#prepareForLogin}), so that a request of the session
 * before, still under way meanwhile, writes nothing back as it ends.
 */
@ApplicationTest
class SignInSessionMoveTests {

    @Autowired
    FindByIndexNameSessionRepository<? extends Session> sessions;
    @Autowired
    SessionLogin logins;

    @Test
    void aRequestUnderWayAsSomebodySignsIn_leavesTheOldIdHoldingNothingOfTheSignIn() throws Exception {
        String before = savedSession(sessions);
        Session underWay = sessions.findById(before);

        MockHttpServletRequest signIn = new MockHttpServletRequest();
        signIn.setCookies(new Cookie("SESSION",
                Base64.getEncoder().encodeToString(before.getBytes(StandardCharsets.UTF_8))));
        new SessionRepositoryFilter<>(sessions).doFilter(signIn, new MockHttpServletResponse(),
                (request, _) -> {
                    SessionLogin.prepareForSignIn((HttpServletRequest) request);
                    ((HttpServletRequest) request).getSession().setAttribute("signedIn", "Ann");
                });
        // The request under way ends after the sign-in, saving the copy it read
        savedAgain(sessions, underWay);

        Session old = sessions.findById(before);
        assertThat(old == null ? null : old.<String>getAttribute("signedIn")).as("the sign-in under the old id").isNull();
        assertThat(old).as("the session before").isNull();
    }

    @Test
    void aRequestUnderWayAtABrowsersFirstCampaignLogin_leavesTheOldIdHoldingNothing() throws Exception {
        String before = savedSession(sessions);
        Session underWay = sessions.findById(before);

        MockHttpServletResponse response = new MockHttpServletResponse();
        new SessionRepositoryFilter<>(sessions).doFilter(withSession(before), response, (request, _) -> {
            SessionLogin.prepareForLogin((HttpServletRequest) request);
            ((HttpServletRequest) request).getSession().setAttribute("loggedIn", "Ann");
        });
        // The request under way ends after the login, saving the copy it read
        savedAgain(sessions, underWay);

        assertThat(sessions.findById(before)).as("the session before").isNull();
        Session after = sessions.findById(idIn(response));
        assertThat(after).as("the browser's session").isNotNull();
        assertThat(after.getId()).isNotEqualTo(before);
        assertThat(after.<String>getAttribute("loggedIn")).isEqualTo("Ann");
        assertThat(after.<String>getAttribute("kept")).as("what the session before held").isEqualTo("a value");
        assertThat(after.getMaxInactiveInterval()).isEqualTo(SessionLogin.KEPT_LOGGED_IN);
    }

    /** It was moved to a new one at its first login. */
    @Test
    void aBrowserThatIsLoggedInAlreadyKeepsItsSessionAtItsNextLogin() throws Exception {
        String loggedIn = savedSession(sessions, SessionLogin.PREFIX + UUID.randomUUID());

        MockHttpServletResponse response = new MockHttpServletResponse();
        new SessionRepositoryFilter<>(sessions).doFilter(withSession(loggedIn), response, (request, _) -> {
            SessionLogin.prepareForLogin((HttpServletRequest) request);
            ((HttpServletRequest) request).getSession().setAttribute("another", "login");
        });

        assertThat(response.getCookie("SESSION")).as("a cookie for another session").isNull();
        Session still = sessions.findById(loggedIn);
        assertThat(still.<String>getAttribute("another")).isEqualTo("login");
    }

    @Test
    void aBrowserWithoutASessionGetsOneAtItsFirstLogin() throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();
        new SessionRepositoryFilter<>(sessions).doFilter(new MockHttpServletRequest(), response, (request, _) -> {
            SessionLogin.prepareForLogin((HttpServletRequest) request);
            ((HttpServletRequest) request).getSession().setAttribute("loggedIn", "Ann");
        });

        Session made = sessions.findById(idIn(response));
        assertThat(made.<String>getAttribute("loggedIn")).isEqualTo("Ann");
    }

    /**
     * The session the browser is moved to is a new one whatever the request's cookies name: the sessions that more
     * session cookies name stay as they are, with nothing of what the browser's holds.
     */
    @ParameterizedTest
    @ValueSource(strings = {"a first campaign login", "a sign-in"})
    void theSessionTheBrowserIsMovedToIsANewOne_alsoWhenTheRequestNamesMoreSessions(String at) throws Exception {
        String own = savedSession(sessions);
        String second = savedSession(sessions, "of the second");
        String third = savedSession(sessions, "of the third");

        MockHttpServletResponse response = new MockHttpServletResponse();
        new SessionRepositoryFilter<>(sessions).doFilter(withSession(own, second, third), response, (request, _) -> {
            if (at.equals("a sign-in")) {
                SessionLogin.prepareForSignIn((HttpServletRequest) request);
            } else {
                SessionLogin.prepareForLogin((HttpServletRequest) request);
            }
            ((HttpServletRequest) request).getSession().setAttribute("loggedIn", "Ann");
        });

        String after = idIn(response);
        assertThat(after).as("the browser's session after").isNotIn(own, second, third);
        assertThat(sessions.findById(own)).as("the session before").isNull();
        Session moved = sessions.findById(after);
        assertThat(moved.getAttributeNames()).containsExactlyInAnyOrder("kept", "loggedIn");
        Session ofTheSecond = sessions.findById(second);
        assertThat(ofTheSecond.getAttributeNames()).as("the second session the request named")
                .containsExactly("of the second");
        Session ofTheThird = sessions.findById(third);
        assertThat(ofTheThird.getAttributeNames()).as("the third session the request named")
                .containsExactly("of the third");
    }

    /**
     * In whatever order the request names its sessions, and with a cookie that names none among them, the browser is
     * moved to a new one: the first session found is the one before, which ends with what it held carried over, and
     * the other stays as it is.
     */
    @ParameterizedTest
    @CsvSource({
            "a first campaign login, another session first",
            "a first campaign login, a cookie that names no session first",
            "a sign-in, another session first",
            "a sign-in, a cookie that names no session first",
    })
    void theSessionTheBrowserIsMovedToIsANewOne_inWhateverOrderTheRequestNamesItsSessions(String at, String order)
            throws Exception {
        String own = savedSession(sessions);
        String other = savedSession(sessions, "of the other");
        String none = UUID.randomUUID().toString();
        boolean otherFirst = order.equals("another session first");
        MockHttpServletRequest named = otherFirst ? withSession(other, own) : withSession(none, own, other);

        MockHttpServletResponse response = new MockHttpServletResponse();
        new SessionRepositoryFilter<>(sessions).doFilter(named, response, (request, _) -> {
            if (at.equals("a sign-in")) {
                SessionLogin.prepareForSignIn((HttpServletRequest) request);
            } else {
                SessionLogin.prepareForLogin((HttpServletRequest) request);
            }
            ((HttpServletRequest) request).getSession().setAttribute("loggedIn", "Ann");
        });

        String before = otherFirst ? other : own;
        String left = otherFirst ? own : other;
        String after = idIn(response);
        assertThat(after).as("the browser's session after").isNotIn(own, other, none);
        assertThat(sessions.findById(before)).as("the first session the request named").isNull();
        Session moved = sessions.findById(after);
        assertThat(moved.getAttributeNames())
                .containsExactlyInAnyOrder(otherFirst ? "of the other" : "kept", "loggedIn");
        Session stays = sessions.findById(left);
        assertThat(stays.getAttributeNames()).as("the session the request named after it")
                .containsExactly(otherFirst ? "kept" : "of the other");
        assertThat(sessions.findById(none)).as("the id that named no session").isNull();
    }

    /**
     * A logout and a sign-in of the browser at the same moment, each with its copy of the session: whichever comes
     * first, the login does not go on in the new session of a browser that was told it is logged out.
     */
    @Test
    void aLogoutASignInOvertookIsRefused_asTheLoginWasTakenAlong() throws Exception {
        UUID place = UUID.randomUUID();
        String before = sessionWithLogin(place);
        MockHttpServletResponse signedIn = new MockHttpServletResponse();

        new SessionRepositoryFilter<>(sessions).doFilter(withSession(before), new MockHttpServletResponse(),
                (request, _) -> {
                    HttpServletRequest logout = (HttpServletRequest) request;
                    assertThat(logout.getSession(false)).as("read before the sign-in").isNotNull();
                    signInOn(before, signedIn);
                    assertThat(logins.logout(place, logout)).as("logged out").isFalse();
                });

        assertThat(sessions.findById(idIn(signedIn)).getAttributeNames()).contains(SessionLogin.PREFIX + place);
        assertThat(asAnswered(before, asking -> logins.logout(naming(place.toString(), asking))))
                .as("a logout that comes with the cookie before").isFalse();
        assertThat(asAnswered(before, asking -> logins.logout(naming(place.toString().toUpperCase(Locale.ROOT),
                asking)))).as("one that spells it otherwise").isFalse();
        assertThat(asAnswered(before, logins::logout)).as("one that names none: the latest").isFalse();
        assertThat(asAnswered(before, asking -> logins.logout(naming("nobody", asking)))).isTrue();
        assertThat(asAnswered(before, asking -> logins.logout(naming(UUID.randomUUID().toString(), asking))))
                .as("one of a login it did not take along").isTrue();
        assertThat(asAnswered(before, logins::signOut)).as("a sign-out that does").isFalse();
        assertThat(asAnswered(idIn(signedIn), logins::signOut)).as("with the new one").isTrue();
    }

    @Test
    void aLogoutBeforeASignInEndsTheLogin_beforeItIsAnswered() throws Exception {
        UUID place = UUID.randomUUID();
        String before = sessionWithLogin(place);
        MockHttpServletResponse signedIn = new MockHttpServletResponse();

        new SessionRepositoryFilter<>(sessions).doFilter(withSession(before), new MockHttpServletResponse(),
                (request, _) -> {
                    assertThat(logins.logout(place, (HttpServletRequest) request)).as("logged out").isTrue();
                    signInOn(before, signedIn);
                });

        assertThat(sessions.findById(idIn(signedIn)).getAttributeNames()).contains("signedIn")
                .doesNotContain(SessionLogin.PREFIX + place);
    }

    @Test
    void aSignOutASignInOvertookIsRefused_andOneBeforeItLeavesItNothing() throws Exception {
        UUID place = UUID.randomUUID();
        String overtaken = sessionWithLogin(place);
        MockHttpServletResponse refused = new MockHttpServletResponse();
        new SessionRepositoryFilter<>(sessions).doFilter(withSession(overtaken), refused,
                (request, _) -> {
                    HttpServletRequest signOut = (HttpServletRequest) request;
                    assertThat(signOut.getSession(false)).isNotNull();
                    signInOn(overtaken, new MockHttpServletResponse());
                    assertThat(logins.signOut(signOut)).as("signed out").isFalse();
                });
        assertThat(refused.getCookie("SESSION")).as("a cookie, which would replace the new session's").isNull();
        assertThat(sessions.findById(overtaken)).isNull();

        String first = sessionWithLogin(place);
        MockHttpServletResponse signedIn = new MockHttpServletResponse();
        new SessionRepositoryFilter<>(sessions).doFilter(withSession(first), signedIn, (request, _) -> {
            HttpServletRequest signIn = (HttpServletRequest) request;
            assertThat(signIn.getSession(false)).isNotNull();
            assertThat(asAnswered(first, logins::signOut)).as("signed out").isTrue();
            SessionLogin.prepareForSignIn(signIn);
            signIn.getSession().setAttribute("signedIn", "Ann");
        });
        assertThat(sessions.findById(idIn(signedIn)).getAttributeNames()).containsExactly("signedIn");
    }

    @Test
    void aSignOutTakesTheBrowsersCookieAway() throws Exception {
        MockHttpServletResponse out = new MockHttpServletResponse();
        String id = sessionWithLogin(UUID.randomUUID());

        new SessionRepositoryFilter<>(sessions).doFilter(withSession(id), out,
                (request, _) -> assertThat(logins.signOut((HttpServletRequest) request)).isTrue());

        assertThat(out.getCookie("SESSION")).isNotNull()
                .satisfies(cookie -> assertThat(cookie.getMaxAge()).isZero());
        assertThat(sessions.findById(id)).isNull();
    }

    /** The database fails: the session may stay there, but the browser loses its cookie, for whoever comes next. */
    @Test
    @SuppressWarnings("unchecked")
    void aSignOutTheDatabaseFailsAtTakesTheCookieAwayToo() throws Exception {
        FindByIndexNameSessionRepository<MapSession> database = mock(FindByIndexNameSessionRepository.class);
        MapSession stored = new MapSession(UUID.randomUUID().toString());
        stored.setAttribute(SessionLogin.PREFIX + UUID.randomUUID(), "a login");
        when(database.findById(stored.getId())).thenReturn(stored);
        RuntimeException away = new IllegalStateException("The database is away");
        doThrow(away).when(database).deleteById(stored.getId());
        KeptSessionRepository<MapSession> failing = keptInFrontOf(database);
        MockHttpServletResponse out = new MockHttpServletResponse();

        new SessionRepositoryFilter<>(failing).doFilter(withSession(stored.getId()), out, (request, _) ->
                assertThatThrownBy(() -> logins.signOut((HttpServletRequest) request)).isSameAs(away));

        assertThat(out.getCookie("SESSION")).isNotNull()
                .satisfies(cookie -> assertThat(cookie.getMaxAge()).isZero());
        verify(database).deleteById(stored.getId()); // once: each try may wait for a connection
        assertThat(failing.findById(stored.getId())).as("ended here all the same").isNull();
    }

    /** The sessions kept in memory in front of these. */
    private static KeptSessionRepository<MapSession> keptInFrontOf(
            FindByIndexNameSessionRepository<MapSession> database) {
        KeptSessions kept = new KeptSessions(mock(JdbcOperations.class), TransactionOperations.withoutTransaction(),
                true, 10, Duration.ofSeconds(30), Clock.systemUTC());
        return new KeptSessionRepository<>(database, kept, new NextSessionId(),
                value -> value.toString().getBytes(StandardCharsets.UTF_8),
                bytes -> new String(bytes, StandardCharsets.UTF_8), new SignedInRequests());
    }

    /** The request, naming the participant whose login it is about. */
    private static HttpServletRequest naming(String place, HttpServletRequest request) {
        return new HttpServletRequestWrapper(request) {
            @Override
            public String getHeader(String name) {
                return name.equals("X-Participant-Id") ? place : super.getHeader(name);
            }
        };
    }

    /** A session moved without a login or sign-in took nothing along that a logout or a sign-out would end. */
    @Test
    void aSessionMovedWithoutALoginRefusesNothing() throws Exception {
        String before = savedSession(sessions);
        signInOn(before, new MockHttpServletResponse());

        assertThat(asAnswered(before, logins::logout)).isTrue();
        assertThat(asAnswered(before, logins::signOut)).isTrue();
    }

    /** A new session with a campaign login of the participant, saved; its id. */
    private String sessionWithLogin(UUID place) {
        return withLogin(sessions, place);
    }

    private static <S extends Session> String withLogin(SessionRepository<S> repository, UUID place) {
        S session = repository.createSession();
        session.setAttribute(SessionLogin.PREFIX + place, new SessionLogin.Kept(
                new ParticipantPrincipal(place, UUID.randomUUID(), Role.PLAYER), 1, 0, null));
        repository.save(session);
        return session.getId();
    }

    /** Somebody signs in on the browser of the session, in a request of its own. */
    private void signInOn(String id, MockHttpServletResponse response) throws IOException, ServletException {
        new AfterSessionSaved().doFilter(withSession(id), response, (outer, answer) ->
                new SessionRepositoryFilter<>(sessions).doFilter(outer, answer, (request, _) -> {
                    SessionLogin.prepareForSignIn((HttpServletRequest) request);
                    ((HttpServletRequest) request).getSession().setAttribute("signedIn", "Ann");
                }));
    }

    /**
     * Two sign-ins at once: the first took the campaign login along, and the second, which found the session ended,
     * does not take the place of where that went. Whoever leaves with the old cookie is not told that it is done.
     */
    @Test
    void aSecondSignInAtTheSameMomentDoesNotHideWhereTheFirstWent() throws Exception {
        UUID place = UUID.randomUUID();
        String id = sessionWithLogin(place);
        MockHttpServletResponse first = new MockHttpServletResponse();
        MockHttpServletResponse second = new MockHttpServletResponse();
        new AfterSessionSaved().doFilter(withSession(id), second, (outer, answer) ->
                new SessionRepositoryFilter<>(sessions).doFilter(outer, answer, (request, _) -> {
                    HttpServletRequest signIn = (HttpServletRequest) request;
                    assertThat(signIn.getSession(false)).isNotNull();
                    signInOn(id, first);
                    SessionLogin.prepareForSignIn(signIn);
                    assertThat(asAnswered(id, leaving -> logins.logout(naming(place.toString(), leaving))))
                            .as("under way").isFalse();
                }));

        String login = SessionLogin.PREFIX + place;
        assertThat(sessions.findById(idIn(first)).getAttributeNames()).contains(login);
        assertThat(sessions.findById(idIn(second)).getAttributeNames()).doesNotContain(login);
        assertThat(asAnswered(id, leaving -> logins.logout(naming(place.toString(), leaving)))).as("logged out")
                .isFalse();
        assertThat(asAnswered(id, logins::signOut)).as("signed out").isFalse();
    }

    /** The boards close before the database is asked to delete the session, which may take long. */
    @Test
    void aSignOutClosesTheBoardsBeforeTheDatabaseIsAsked() throws Exception {
        MapSession stored = new MapSession(UUID.randomUUID().toString());
        stored.setAttribute(SessionLogin.PREFIX + UUID.randomUUID(), "a login");
        FindByIndexNameSessionRepository<MapSession> database = mock();
        when(database.findById(stored.getId())).thenReturn(stored);

        ParticipantSockets sockets = mock();
        SessionLogin leaving = new SessionLogin(mock(), sockets);

        new SessionRepositoryFilter<>(keptInFrontOf(database)).doFilter(withSession(stored.getId()),
                new MockHttpServletResponse(), (request, _) ->
                        assertThat(leaving.signOut((HttpServletRequest) request)).isTrue());

        InOrder order = inOrder(sockets, database);
        order.verify(sockets).closeBrowser(stored.getId());
        order.verify(database, atLeastOnce()).deleteById(stored.getId());
    }

    /** A sign-in between the check and the login: the join gets no session of its own, nor a cookie for one. */
    @Test
    void aSignInJustBeforeAFirstLoginIsMadeRefusesIt_andTheNewCookieStays() throws Exception {
        String id = savedSession(sessions);
        MockHttpServletResponse signedIn = new MockHttpServletResponse();
        MockHttpServletResponse refused = new MockHttpServletResponse();
        new SessionRepositoryFilter<>(sessions).doFilter(withSession(id), refused, (request, _) -> {
            HttpServletRequest join = (HttpServletRequest) request;
            logins.requireNotMoved(join);
            assertThat(join.getSession(false)).isNotNull();
            Session another = sessions.findById(id); // another tab logs in there first, which the sign-in takes along
            another.setAttribute(SessionLogin.PREFIX + UUID.randomUUID(), "a login");
            savedAgain(sessions, another);
            signInOn(id, signedIn);
            assertThatThrownBy(() -> SessionLogin.prepareForLogin(join)).hasMessageContaining("409");
        });

        assertThat(refused.getCookie("SESSION")).isNull();
        assertThat(asAnswered(id, logins::signOut)).as("signed out: the sign-in's move is still told of").isFalse();
        assertThat(sessions.findById(idIn(signedIn)).getAttributeNames()).contains("signedIn");
    }

    /** The logout is tried again as the request ends when its write failed, but not when that was a wait in vain. */
    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void aLogoutThatCouldNotBeSavedIsTriedOnceMore_unlessThereWasNoConnection(boolean noConnection) throws Exception {
        UUID place = UUID.randomUUID();
        String login = SessionLogin.PREFIX + place;
        MapSession stored = new MapSession(UUID.randomUUID().toString());
        stored.setAttribute(login, "a login");
        AtomicReference<RuntimeException> failure = new AtomicReference<>();
        AtomicInteger saves = new AtomicInteger();
        FindByIndexNameSessionRepository<MapSession> database = mock();
        when(database.findById(stored.getId())).thenAnswer(_ -> new MapSession(stored));
        doAnswer(call -> {
            saves.incrementAndGet();
            if (failure.get() != null) {
                throw failure.get();
            }
            call.<MapSession>getArgument(0).getAttributeNames().forEach(name ->
                    assertThat(name).isNotEqualTo(login));
            stored.removeAttribute(login);
            return null;
        }).when(database).save(any());
        KeptSessionRepository<MapSession> failing = keptInFrontOf(database);
        RuntimeException away = noConnection ? new TransientDataAccessResourceException("No connection",
                new SQLTransientConnectionException("None in time")) : new IllegalStateException("The write failed");
        failure.set(away);

        new SessionRepositoryFilter<>(failing).doFilter(withSession(stored.getId()), new MockHttpServletResponse(),
                (request, _) -> {
                    assertThatThrownBy(() -> logins.logout(place, (HttpServletRequest) request)).isSameAs(away);
                    failure.set(null);
                });

        assertThat(saves).hasValue(noConnection ? 1 : 2);
        assertThat(stored.getAttributeNames().contains(login)).isEqualTo(noConnection);
    }

    /** A request that would log in to a campaign on a session a sign-in has moved is refused; any other is not. */
    @Test
    void aFirstLoginOvertakenByASignInIsRefused() throws Exception {
        for (boolean overtaken : List.of(true, false)) {
            String id = savedSession(sessions);
            new SessionRepositoryFilter<>(sessions).doFilter(withSession(id), new MockHttpServletResponse(),
                    (request, _) -> {
                        HttpServletRequest join = (HttpServletRequest) request;
                        assertThat(join.getSession(false)).isNotNull();
                        if (overtaken) {
                            signInOn(id, new MockHttpServletResponse());
                            assertThatThrownBy(() -> logins.requireNotMoved(join)).hasMessageContaining("409");
                        } else {
                            logins.requireNotMoved(join);
                        }
                    });
        }
    }

    /** What a request of the browser of the session, of its own, is answered. */
    private boolean asAnswered(String id, Predicate<HttpServletRequest> asked) throws IOException, ServletException {
        AtomicBoolean answer = new AtomicBoolean();
        new SessionRepositoryFilter<>(sessions).doFilter(withSession(id), new MockHttpServletResponse(),
                (request, _) -> answer.set(asked.test((HttpServletRequest) request)));
        return answer.get();
    }

    /** A request of the browser with a session cookie for each id, in that order. */
    private static MockHttpServletRequest withSession(String... ids) {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setCookies(Arrays.stream(ids).map(id -> new Cookie("SESSION",
                Base64.getEncoder().encodeToString(id.getBytes(StandardCharsets.UTF_8)))).toArray(Cookie[]::new));
        return request;
    }

    /** The id of the session the response's cookie names. */
    private static String idIn(MockHttpServletResponse response) {
        Cookie cookie = response.getCookie("SESSION");
        assertThat(cookie).as("the cookie of the browser's session").isNotNull();
        return new String(Base64.getDecoder().decode(cookie.getValue()), StandardCharsets.UTF_8);
    }

    /** A new session holding one attribute, saved; its id. */
    private static <S extends Session> String savedSession(SessionRepository<S> repository) {
        return savedSession(repository, "kept");
    }

    /** A new session holding an attribute of the name, saved; its id. */
    private static <S extends Session> String savedSession(SessionRepository<S> repository, String name) {
        S session = repository.createSession();
        session.setAttribute(name, "a value");
        repository.save(session);
        return session.getId();
    }

    /** Saves a copy of a session read earlier, as a request does as it ends (its last access always changes). */
    @SuppressWarnings("unchecked")
    private static <S extends Session> void savedAgain(SessionRepository<S> repository, Session copy) {
        copy.setLastAccessedTime(Instant.now());
        repository.save((S) copy);
    }
}
