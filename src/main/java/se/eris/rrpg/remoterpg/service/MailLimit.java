package se.eris.rrpg.remoterpg.service;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.Nullable;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;

/**
 * How many emails the server sends within a day, to everybody together and to one address, so that nobody can use up
 * what the mail service takes in a day, or have the server write to somebody without end. Kept in this server's memory:
 * a restart starts the count anew.
 */
@Slf4j
final class MailLimit {

    /**
     * The most to one address: as many messages as one user can cause in a day, who may add
     * {@link Users#MOST_ADDED_A_DAY} ways to sign in and remove them again. Past it are only those who delete their
     * account and sign up again.
     */
    static final int MOST_TO_ONE = 2 * Users.MOST_ADDED_A_DAY;
    private static final Duration DAY = Duration.ofDays(1);

    /** One email that counts: compared by identity, as two may go to one address at the same moment. */
    static final class Counted {
        private final String address;
        private final Instant at;

        private Counted(String address, Instant at) {
            this.address = address;
            this.at = at;
        }
    }

    private final int most;
    private final Clock clock;
    /** Those of the last day, the oldest first: {@link #most} at most. */
    private final Deque<Counted> counted = new ArrayDeque<>();
    private @Nullable Instant warnedAt;

    MailLimit(int most, Clock clock) {
        this.most = most;
        this.clock = clock;
    }

    /** Counts an email to the address that is about to be sent; null when it may not be sent now. */
    synchronized @Nullable Counted take(String address) {
        Instant now = clock.instant();
        Instant since = now.minus(DAY);
        while (!counted.isEmpty() && !counted.getFirst().at.isAfter(since)) {
            counted.removeFirst();
        }
        if (counted.size() >= most) {
            warn(now);
            return null;
        }
        if (counted.stream().filter(one -> one.address.equalsIgnoreCase(address)).count() >= MOST_TO_ONE) {
            return null;
        }
        Counted one = new Counted(address, now);
        counted.addLast(one);
        return one;
    }

    /** Counts it no longer: the mail server never got it. */
    synchronized void giveBack(Counted one) {
        counted.removeIf(other -> other == one);
    }

    /** Says so once a day, as those that wait ask again and again. */
    private void warn(Instant now) {
        if (warnedAt == null || !warnedAt.isAfter(now.minus(DAY))) {
            warnedAt = now;
            log.warn("No more emails are sent for now: {} were sent within a day (RRPG_MAIL_MOST_A_DAY). "
                    + "Those that wait are tried again within a day", most);
        }
    }
}
