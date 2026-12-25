package se.eris.rrpg.remoterpg.security;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.session.Session;
import org.springframework.session.SessionRepository;
import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.session.web.http.SessionRepositoryFilter;
import se.eris.rrpg.remoterpg.ApplicationTest;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Arrays;
import java.util.Base64;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * A sign-in, and a browser's first campaign login, move the browser to a new session in the database
 * ({@link SessionLogin#prepareForSignIn}, {@link SessionLogin#prepareForLogin}), so that a request of the session
 * before, still under way meanwhile, writes nothing back as it ends.
 */
@ApplicationTest
class SignInSessionMoveTests {

    @Autowired
    FindByIndexNameSessionRepository<? extends Session> sessions;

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
