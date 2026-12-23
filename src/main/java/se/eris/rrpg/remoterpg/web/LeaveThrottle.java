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
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

/**
 * Limits how many leave a campaign in a while. Its players are at most so many, which bounds how often somebody with the
 * invitation code can join as somebody new; leaving gives the place back, so joining and leaving in a row would tell the
 * GMs of new names without end. Counted for the campaign, whoever leaves: a guest is somebody new each time. Kept in
 * this server's memory (see "One instance" in CLAUDE.md).
 */
@Component
public class LeaveThrottle {

    private static final Duration WINDOW = Duration.ofHours(1);

    private final int max;
    private final Clock clock;
    /** When the latest left, per campaign, the oldest first. */
    private final Map<UUID, Deque<Instant>> left = new HashMap<>();

    @Autowired
    public LeaveThrottle(@Value("${rrpg.leave.max-per-hour:20}") int max) {
        this(max, Clock.systemUTC());
    }

    LeaveThrottle(int max, Clock clock) {
        this.max = max;
        this.clock = clock;
    }

    /** Refuses with 429 Too Many Requests while as many as may have left the campaign within the hour. */
    public synchronized void require(UUID campaignId) {
        Deque<Instant> recent = left.get(campaignId);
        if (recent != null) {
            forgetOld(recent);
            if (recent.size() >= max) {
                throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                        "Many have left this campaign lately; try again in an hour");
            }
        }
    }

    /** Somebody has left the campaign. */
    public synchronized void left(UUID campaignId) {
        left.computeIfAbsent(campaignId, _ -> new ArrayDeque<>()).addLast(clock.instant());
    }

    /** Forgets the campaigns nobody has left within the hour, so the map does not keep growing. */
    @Scheduled(fixedRate = 600_000)
    public synchronized void sweep() {
        left.values().removeIf(recent -> {
            forgetOld(recent);
            return recent.isEmpty();
        });
    }

    /** How many campaigns somebody has left lately. */
    synchronized int campaigns() {
        return left.size();
    }

    private void forgetOld(Deque<Instant> recent) {
        Instant cutoff = clock.instant().minus(WINDOW);
        while (!recent.isEmpty() && !recent.peekFirst().isAfter(cutoff)) {
            recent.removeFirst();
        }
    }
}
