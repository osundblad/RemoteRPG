package se.eris.rrpg.remoterpg.security;

import jakarta.servlet.http.HttpServletRequest;
import org.jspecify.annotations.NonNull;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * The requests under way that were let in with a browser's sign-in, by the id of the browser's HTTP session. A request
 * holds a copy of its session read as it arrived, which still has the sign-in after another request has ended it; so
 * signing a browser out, or ending its session for a block or a deletion, marks that browser's requests under way, and
 * {@link LetIn} refuses one once its body has arrived. A request is here only while it is handled: bounded by the
 * requests in flight, and empty after a restart, as are the requests. A session that ended is remembered for
 * {@link #REMEMBERED} too, so a request that read its copy of the session just before and comes here just after is
 * marked as it comes.
 */
@Component
public class SignedInRequests {

    /** The request attribute that holds the request's mark. */
    private static final String ATTRIBUTE = SignedInRequests.class.getName();

    /** Whether the browser's sign-in has ended since the request was let in. */
    public static final class Mark {
        private volatile boolean ended;
    }

    /** How long an ended session is remembered: far longer than a request takes from reading its session to here. */
    static final Duration REMEMBERED = Duration.ofMinutes(1);

    private final Map<String, Set<Mark>> underWay = new ConcurrentHashMap<>();
    private final Map<String, Instant> endedAt = new ConcurrentHashMap<>();
    private final Clock clock;

    public SignedInRequests() {
        this(Clock.systemUTC());
    }

    SignedInRequests(Clock clock) {
        this.clock = clock;
    }

    /** Adds the request, let in with the sign-in of the session {@code sessionId}; {@link #finished} takes it away. */
    public @NonNull Mark started(HttpServletRequest request, String sessionId) {
        Mark mark = new Mark();
        underWay.compute(sessionId, (_, marks) -> {
            Set<Mark> all = marks == null ? ConcurrentHashMap.newKeySet() : marks;
            all.add(mark);
            return all;
        });
        // After it is under way, so that an end at the same moment is seen here or marks it there
        Instant ended = endedAt.get(sessionId);
        if (ended != null && ended.isAfter(clock.instant().minus(REMEMBERED))) {
            mark.ended = true;
        }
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
        Instant now = clock.instant();
        endedAt.values().removeIf(at -> !at.isAfter(now.minus(REMEMBERED)));
        endedAt.put(sessionId, now);
        underWay.computeIfPresent(sessionId, (_, marks) -> {
            marks.forEach(mark -> mark.ended = true);
            return marks;
        });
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
