package se.eris.rrpg.remoterpg.security;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import se.eris.rrpg.remoterpg.domain.Role;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** A browser's campaign logins, kept in its HTTP session. */
class SessionLoginTests {

    private final SessionLogin logins = new SessionLogin();
    private final MockHttpServletRequest request = new MockHttpServletRequest();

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
        assertThat(logins.selected(request)).contains(third);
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
     * Against session fixation, a session the browser had before its first login gets a new id; once logged in, it
     * keeps its id (another tab's request that read the session before would write the old id back).
     */
    @Test
    void theSessionGetsANewIdAtTheFirstLoginOnly() {
        request.getSession(true).setAttribute("before", "anything");
        String before = request.getSession().getId();

        logins.login(login(), request);
        String loggedIn = request.getSession().getId();
        logins.login(login(), request);

        assertThat(loggedIn).isNotEqualTo(before);
        assertThat(request.getSession().getId()).isEqualTo(loggedIn);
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

    /**
     * The logins of a session from before each had an attribute of its own (all in one map, the oldest first) are
     * read as they were, and moved, older than the new one, at the next login.
     */
    @Test
    void loginsKeptAllInOneAreReadAndMoved() {
        ParticipantPrincipal oldest = login();
        ParticipantPrincipal old = login();
        LinkedHashMap<UUID, ParticipantPrincipal> allInOne = new LinkedHashMap<>();
        allInOne.put(oldest.participantId(), oldest);
        allInOne.put(old.participantId(), old);
        request.getSession(true).setAttribute(SessionLogin.ALL_IN_ONE, allInOne);
        String id = request.getSession().getId();

        assertThat(logins.all(request)).containsExactly(old, oldest);
        assertThat(logins.selected(request)).contains(old);

        ParticipantPrincipal fresh = login();
        logins.login(fresh, request);

        assertThat(request.getSession().getId()).as("logged in already").isEqualTo(id);
        assertThat(request.getSession().getAttribute(SessionLogin.ALL_IN_ONE)).isNull();
        assertThat(logins.all(request)).containsExactly(fresh, old, oldest);
    }
}
