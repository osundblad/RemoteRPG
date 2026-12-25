package se.eris.rrpg.remoterpg.security;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.Test;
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
import java.util.Base64;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * A sign-in moves the browser to a new session in the database ({@link SessionLogin#prepareForSignIn}), so that a
 * request of the session before, still under way as somebody signs in, writes nothing back as it ends.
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

    /** A new session holding one attribute, saved; its id. */
    private static <S extends Session> String savedSession(SessionRepository<S> repository) {
        S session = repository.createSession();
        session.setAttribute("kept", "a value");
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
