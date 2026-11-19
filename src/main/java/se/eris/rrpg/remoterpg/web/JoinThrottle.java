package se.eris.rrpg.remoterpg.web;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Limits guessing join codes: a client (by address) that has entered {@code max-failures} wrong codes within the
 * window must wait until the oldest of them is out of it. Joining with a right code is never counted, so a table of
 * players behind one address is not held up. Behind the reverse proxy the address is the one it forwards.
 */
@Component
public class JoinThrottle {

    private final int maxFailures;
    private final Duration window;
    private final Clock clock;
    /** Per client address, the times of their recent wrong codes, oldest first. */
    private final Map<String, Deque<Instant>> failures = new ConcurrentHashMap<>();

    @Autowired
    public JoinThrottle(@Value("${rrpg.join.max-failures:10}") int maxFailures,
                        @Value("${rrpg.join.window:10m}") Duration window) {
        this(maxFailures, window, Clock.systemUTC());
    }

    JoinThrottle(int maxFailures, Duration window, Clock clock) {
        this.maxFailures = maxFailures;
        this.window = window;
        this.clock = clock;
    }

    /**
     * Starts a join attempt, counted as a wrong code until {@link Attempt#cleared} says it was not one; refuses with
     * 429 Too Many Requests while the client has used up its wrong codes. Counting first, in one step with the check,
     * keeps many guesses sent at once from all passing the check before any of them is counted.
     */
    public Attempt attempt(String client) {
        while (true) {
            Deque<Instant> recent = failures.computeIfAbsent(client, _ -> new ArrayDeque<>());
            synchronized (recent) {
                if (failures.get(client) != recent) {
                    continue; // swept away meanwhile: count in the one there is now
                }
                forgetOld(recent);
                if (recent.size() >= maxFailures) {
                    throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                            "Too many wrong join codes; try again in a few minutes");
                }
                Instant at = clock.instant();
                recent.addLast(at);
                return new Attempt(recent, at);
            }
        }
    }

    /** A join attempt, counted as a wrong code unless it is cleared. */
    public static final class Attempt {
        private final Deque<Instant> recent;
        private final Instant at;

        private Attempt(Deque<Instant> recent, Instant at) {
            this.recent = recent;
            this.at = at;
        }

        /** The code was right (or the request failed for another reason): it no longer counts. */
        public void cleared() {
            synchronized (recent) {
                recent.removeFirstOccurrence(at);
            }
        }
    }

    /** Forgets clients whose wrong codes are all out of the window, so the map does not keep growing. */
    @Scheduled(fixedRate = 60_000)
    public void sweep() {
        failures.entrySet().removeIf(entry -> {
            synchronized (entry.getValue()) {
                forgetOld(entry.getValue());
                return entry.getValue().isEmpty();
            }
        });
    }

    int clients() {
        return failures.size();
    }

    private void forgetOld(Deque<Instant> recent) {
        Instant cutoff = clock.instant().minus(window);
        while (!recent.isEmpty() && !recent.peekFirst().isAfter(cutoff)) {
            recent.removeFirst();
        }
    }
}
