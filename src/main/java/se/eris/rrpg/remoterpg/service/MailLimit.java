package se.eris.rrpg.remoterpg.service;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.Nullable;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.HashMap;
import java.util.Map;

/**
 * How many emails the server sends within a day, to everybody together and to one address, so that nobody can use up
 * what the mail service takes in a day, or have the server write to somebody without end.
 * <p>
 * Half of a day's emails are for changes to users an admin has approved, the other half for everybody else's, as
 * anybody can sign up. The second half of each is kept for addresses that have had none within the day, so that many to
 * a few do not keep the first one from somebody else. Kept in this server's memory: a restart starts the count anew.
 */
@Slf4j
final class MailLimit {

    /**
     * The most to one address: enough for {@link Users#MOST_ADDED_A_DAY} ways to sign in that are added and removed
     * again. Who also removes ways added before, or signs up anew, can get past it: whoever reads the address has been
     * told ten times by then.
     */
    static final int MOST_TO_ONE = 2 * Users.MOST_ADDED_A_DAY;
    private static final Duration DAY = Duration.ofDays(1);

    /** One email that counts: compared by identity, as two may go to one address at the same moment. */
    static final class Counted {
        private final String address;
        private final boolean approved;
        private final Instant at;

        private Counted(String address, boolean approved, Instant at) {
            this.address = address;
            this.approved = approved;
            this.at = at;
        }
    }

    private final int most;
    private final Clock clock;
    /** Those of the last day, the oldest first: {@link #most} at most. */
    private final Deque<Counted> counted = new ArrayDeque<>();
    /** When each warning was last given. */
    private final Map<String, Instant> warnedAt = new HashMap<>();

    MailLimit(int most, Clock clock) {
        this.most = most;
        this.clock = clock;
    }

    /**
     * Counts an email to the address that is about to be sent, about a user who is {@code approved} or not; null when
     * it may not be sent now.
     */
    synchronized @Nullable Counted take(String address, boolean approved) {
        Instant now = clock.instant();
        Instant since = now.minus(DAY);
        while (!counted.isEmpty() && !counted.getFirst().at.isAfter(since)) {
            counted.removeFirst();
        }
        int share = approved ? most - most / 2 : most / 2;
        long used = counted.stream().filter(one -> one.approved == approved).count();
        String whose = approved ? "approved users" : "users not approved";
        if (used >= share) {
            warn("No more emails about " + whose + " are sent for now: their half of RRPG_MAIL_MOST_A_DAY was sent "
                    + "within a day", now);
            return null;
        }
        long had = counted.stream().filter(one -> one.address.equalsIgnoreCase(address)).count();
        if (had >= MOST_TO_ONE) {
            warn("No more emails are sent to an address for now: it had its most within a day", now);
            return null;
        }
        if (had > 0 && used >= share - share / 2) {
            warn("Emails about " + whose + " go only to addresses that had none within a day for now: a quarter of "
                    + "RRPG_MAIL_MOST_A_DAY was sent", now);
            return null;
        }
        Counted one = new Counted(address, approved, now);
        counted.addLast(one);
        return one;
    }

    /** Counts it no longer: the mail server never got it. */
    synchronized void giveBack(Counted one) {
        counted.removeIf(other -> other == one);
    }

    /** Says each of them once a day, as those that wait ask again and again. */
    private void warn(String warning, Instant now) {
        Instant last = warnedAt.get(warning);
        if (last == null || !last.isAfter(now.minus(DAY))) {
            warnedAt.put(warning, now);
            log.warn(warning);
        }
    }
}
