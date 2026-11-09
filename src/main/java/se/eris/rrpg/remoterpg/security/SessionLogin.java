package se.eris.rrpg.remoterpg.security;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import org.springframework.stereotype.Component;

import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * The campaigns a browser is logged in to: every join or create adds a login to the HTTP session, so each browser tab
 * can be in a campaign of its own. A tab names its login (by participant id) in the {@value #HEADER} header, or the
 * {@value #PARAM} query parameter for the WebSocket; without one, the latest login is used.
 */
@Component
public class SessionLogin {

    public static final String HEADER = "X-Participant-Id";
    public static final String PARAM = "participant";
    /** Logins kept per browser; the oldest goes first. */
    public static final int MAX_LOGINS = 20;

    private static final String ATTRIBUTE = SessionLogin.class.getName() + ".logins";

    public void login(ParticipantPrincipal principal, HttpServletRequest request) {
        if (request.getSession(false) != null) {
            request.changeSessionId(); // prevent session fixation
        }
        HttpSession session = request.getSession(true);
        synchronized (this) {
            LinkedHashMap<UUID, ParticipantPrincipal> logins = new LinkedHashMap<>(stored(session));
            logins.remove(principal.participantId());
            logins.put(principal.participantId(), principal);
            while (logins.size() > MAX_LOGINS) {
                logins.remove(logins.keySet().iterator().next());
            }
            session.setAttribute(ATTRIBUTE, logins);
        }
    }

    /** Logs one participant out; the HTTP session ends with the last login. */
    public void logout(UUID participantId, HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session == null) {
            return;
        }
        synchronized (this) {
            LinkedHashMap<UUID, ParticipantPrincipal> logins = new LinkedHashMap<>(stored(session));
            logins.remove(participantId);
            if (logins.isEmpty()) {
                session.invalidate();
            } else {
                session.setAttribute(ATTRIBUTE, logins);
            }
        }
    }

    /** Every login of the browser, the latest first. */
    public List<ParticipantPrincipal> all(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session == null) {
            return List.of();
        }
        List<ParticipantPrincipal> all = new ArrayList<>(stored(session).values());
        Collections.reverse(all);
        return all;
    }

    /** The login the request names, or the latest when it names none; empty when it names one the browser lacks. */
    public Optional<ParticipantPrincipal> selected(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session == null) {
            return Optional.empty();
        }
        LinkedHashMap<UUID, ParticipantPrincipal> logins = stored(session);
        String named = request.getHeader(HEADER);
        if (named == null || named.isBlank()) {
            named = queryParameter(request.getQueryString());
        }
        if (named == null || named.isBlank()) {
            return logins.values().stream().reduce((first, second) -> second);
        }
        try {
            return Optional.ofNullable(logins.get(UUID.fromString(named.trim())));
        } catch (IllegalArgumentException e) {
            return Optional.empty();
        }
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

    @SuppressWarnings("unchecked")
    private static LinkedHashMap<UUID, ParticipantPrincipal> stored(HttpSession session) {
        Object logins = session.getAttribute(ATTRIBUTE);
        return logins instanceof LinkedHashMap<?, ?> map
                ? (LinkedHashMap<UUID, ParticipantPrincipal>) map
                : new LinkedHashMap<>();
    }
}
