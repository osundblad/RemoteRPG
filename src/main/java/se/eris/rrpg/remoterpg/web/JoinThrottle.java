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

    /** Refuses with 429 Too Many Requests while the client has used up its wrong codes. */
    public void check(String client) {
        Deque<Instant> recent = failures.get(client);
        if (recent == null) {
            return;
        }
        synchronized (recent) {
            forgetOld(recent);
            if (recent.size() >= maxFailures) {
                throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                        "Too many wrong join codes; try again in a few minutes");
            }
        }
    }

    /** Counts a wrong code from the client. */
    public void failed(String client) {
        Deque<Instant> recent = failures.computeIfAbsent(client, _ -> new ArrayDeque<>());
        synchronized (recent) {
            forgetOld(recent);
            recent.addLast(clock.instant());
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
