package se.eris.rrpg.remoterpg.security;

import jakarta.servlet.http.HttpServletRequest;
import org.jspecify.annotations.NonNull;
import org.springframework.stereotype.Component;

import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * The requests under way that were let in with a browser's sign-in, by the id of the browser's HTTP session. A request
 * holds a copy of its session read as it arrived, which still has the sign-in after another request has ended it; so
 * signing a browser out, or ending its session for a block or a deletion, marks that browser's requests under way, and
 * {@link LetIn} refuses one once its body has arrived. A request is here only while it is handled: bounded by the
 * requests in flight, and empty after a restart, as are the requests.
 */
@Component
public class SignedInRequests {

    /** The request attribute that holds the request's mark. */
    private static final String ATTRIBUTE = SignedInRequests.class.getName();

    /** Whether the browser's sign-in has ended since the request was let in. */
    public static final class Mark {
        private volatile boolean ended;
    }

    private final Map<String, Set<Mark>> underWay = new ConcurrentHashMap<>();

    /** Adds the request, let in with the sign-in of the session {@code sessionId}; {@link #finished} takes it away. */
    public @NonNull Mark started(HttpServletRequest request, String sessionId) {
        Mark mark = new Mark();
        underWay.computeIfAbsent(sessionId, _ -> ConcurrentHashMap.newKeySet()).add(mark);
        request.setAttribute(ATTRIBUTE, mark);
        return mark;
    }

    /** Takes the request away once it has been handled. */
    public void finished(String sessionId, Mark mark) {
        underWay.computeIfPresent(sessionId, (_, marks) -> {
            marks.remove(mark);
            return marks.isEmpty() ? null : marks;
        });
    }

    /** Marks the requests under way of the session, whose sign-in has ended (signed out, or the session ended). */
    public void ended(String sessionId) {
        Set<Mark> marks = underWay.get(sessionId);
        if (marks != null) {
            marks.forEach(mark -> mark.ended = true);
        }
    }

    /** Whether the request's sign-in still stands: true for a request let in without one. */
    public boolean stillSignedIn(HttpServletRequest request) {
        return !(request.getAttribute(ATTRIBUTE) instanceof Mark mark) || !mark.ended;
    }

    /** How many sessions have requests under way: for the tests, that nothing stays once they are handled. */
    int sessionsUnderWay() {
        return underWay.size();
    }
}
