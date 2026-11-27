package se.eris.rrpg.remoterpg.security;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.stereotype.Component;

import java.io.Serial;
import java.io.Serializable;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * The campaigns a browser is logged in to: every join or create adds a login to the HTTP session, so each browser tab
 * can be in a campaign of its own. A tab names its login (by participant id) in the {@value #HEADER} header, or the
 * {@value #PARAM} query parameter for the WebSocket; without one, the latest login is used.
 * <p>
 * Each login is an attribute of the session of its own ({@value #PREFIX} and the participant's id). Each request has a
 * copy of the session of its own, read when it starts, and only the attributes it changes are written when it ends:
 * two tabs logging in at once each add their own, rather than each writing the whole list as it read it, which would
 * keep only the one that ended last. (A lock here would not help: each request has its own copy.)
 * <p>
 * The session gets a new id when it gets its first login or sign-in, against session fixation (see
 * {@link #renewIdOnFirstLogin}), and not again: a request of another tab that read the session before would write the
 * old id back when it ends, and the browser, which has the new one, would lose its session. That leaves a session
 * somebody else planted once it holds their login (a guest's, say) to whoever logs in on it later; so in production its
 * cookie is named {@code __Host-SESSION} (see docker-compose.yaml), which browsers take only from this host itself over
 * HTTPS, for every path and no other domain: neither a sibling subdomain nor a plain-HTTP response can plant one.
 */
@Component
public class SessionLogin {

    private static final String HEADER = "X-Participant-Id";
    private static final String PARAM = "participant";
    /** Logins kept per browser; the oldest goes first. */
    private static final int MAX_LOGINS = 20;
    /** How long a session with a login or sign-in is kept while unused. */
    public static final Duration KEPT_LOGGED_IN = Duration.ofHours(12);

    /** What the attribute of each login is named, before the participant's id. */
    static final String PREFIX = SessionLogin.class.getName() + ".login.";
    /** The attribute the logins were kept in together, before each had its own; read, and moved on the next change. */
    static final String ALL_IN_ONE = SessionLogin.class.getName() + ".logins";

    /** A login as kept in the session: the participant, and when the browser logged in as them (for the order). */
    record Kept(ParticipantPrincipal login, long at) implements Serializable {
        @Serial
        private static final long serialVersionUID = 1L;
    }

    public void login(ParticipantPrincipal principal, HttpServletRequest request) {
        prepareForLogin(request);
        HttpSession session = request.getSession(true);
        moveAllInOne(session);
        List<Kept> logins = new ArrayList<>(stored(session));
        logins.removeIf(kept -> kept.login().participantId().equals(principal.participantId()));
        long latest = logins.stream().mapToLong(Kept::at).max().orElse(0);
        session.setAttribute(PREFIX + principal.participantId(),
                new Kept(principal, Math.max(System.currentTimeMillis(), latest + 1)));
        logins.stream().sorted(Comparator.comparingLong(Kept::at).reversed()).skip(MAX_LOGINS - 1)
                .forEach(oldest -> session.removeAttribute(PREFIX + oldest.login().participantId()));
    }

    /**
     * Readies the browser's HTTP session for a login or sign-in about to be kept in it: a new id when it is the first
     * ({@link #renewIdOnFirstLogin}), and kept {@link #KEPT_LOGGED_IN} while unused. A session without one (a sign-in
     * under way, which anybody can start) is kept only {@code server.servlet.session.timeout}, 30 minutes.
     */
    public static void prepareForLogin(HttpServletRequest request) {
        renewIdOnFirstLogin(request);
        request.getSession(true).setMaxInactiveInterval((int) KEPT_LOGGED_IN.toSeconds());
    }

    /**
     * Gives the browser's HTTP session a new id, against session fixation (someone who made the browser use a session
     * whose id they know, and then shares what is logged in to it), when it is not logged in nor signed in yet: once
     * it is, it had a new id then, which nobody else knows.
     */
    public static void renewIdOnFirstLogin(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session != null && !holdsLoginOrSignIn(session)) {
            request.changeSessionId();
        }
    }

    private static boolean holdsLoginOrSignIn(HttpSession session) {
        return session.getAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY) != null
                || session.getAttribute(ALL_IN_ONE) != null
                || Collections.list(session.getAttributeNames()).stream().anyMatch(name -> name.startsWith(PREFIX));
    }

    /**
     * Logs one participant out. The HTTP session stays, with the browser's sign-in (Google, Discord or Telegram) if it
     * has one, also when this was its last login: only signing out ends it (see AccessControl.md).
     */
    public void logout(UUID participantId, HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session == null) {
            return;
        }
        moveAllInOne(session);
        session.removeAttribute(PREFIX + participantId);
    }

    /** Every login of the browser, the latest first. */
    public List<ParticipantPrincipal> all(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session == null) {
            return List.of();
        }
        return stored(session).stream().sorted(Comparator.comparingLong(Kept::at).reversed()).map(Kept::login)
                .toList();
    }

    /** The login the request names, or the latest when it names none; empty when it names one the browser lacks. */
    public Optional<ParticipantPrincipal> selected(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session == null) {
            return Optional.empty();
        }
        String named = request.getHeader(HEADER);
        if (named == null || named.isBlank()) {
            named = queryParameter(request.getQueryString());
        }
        if (named == null || named.isBlank()) {
            return stored(session).stream().max(Comparator.comparingLong(Kept::at)).map(Kept::login);
        }
        UUID participantId;
        try {
            participantId = UUID.fromString(named.trim());
        } catch (IllegalArgumentException e) {
            return Optional.empty();
        }
        return stored(session).stream().map(Kept::login).filter(login -> login.participantId().equals(participantId))
                .findFirst();
    }

    /** Only from the query string: reading request parameters would parse a form or multipart body too early. */
    private static String queryParameter(String query) {
        if (query == null) {
            return null;
        }
        for (String pair : query.split("&")) {
            if (pair.startsWith(PARAM + "=")) {
                return URLDecoder.decode(pair.substring(PARAM.length() + 1), StandardCharsets.UTF_8);
            }
        }
        return null;
    }

    /** The session's logins, in no order; those kept all in one attribute come before every other. */
    private static List<Kept> stored(HttpSession session) {
        List<Kept> logins = new ArrayList<>(allInOne(session));
        for (String name : Collections.list(session.getAttributeNames())) {
            if (name.startsWith(PREFIX) && session.getAttribute(name) instanceof Kept kept) {
                logins.removeIf(old -> old.login().participantId().equals(kept.login().participantId()));
                logins.add(kept);
            }
        }
        return logins;
    }

    /** The logins kept all in one attribute, the oldest first, as before each had its own. */
    private static List<Kept> allInOne(HttpSession session) {
        if (!(session.getAttribute(ALL_IN_ONE) instanceof LinkedHashMap<?, ?> map)) {
            return List.of();
        }
        List<Kept> logins = new ArrayList<>();
        for (Map.Entry<?, ?> entry : map.entrySet()) {
            if (entry.getValue() instanceof ParticipantPrincipal login) {
                logins.add(new Kept(login, logins.size()));
            }
        }
        return logins;
    }

    /** Gives each login kept all in one attribute an attribute of its own, older than every other. */
    private static void moveAllInOne(HttpSession session) {
        List<Kept> old = allInOne(session);
        if (session.getAttribute(ALL_IN_ONE) == null) {
            return;
        }
        for (Kept kept : old) {
            if (session.getAttribute(PREFIX + kept.login().participantId()) == null) {
                session.setAttribute(PREFIX + kept.login().participantId(), kept);
            }
        }
        session.removeAttribute(ALL_IN_ONE);
    }
}
