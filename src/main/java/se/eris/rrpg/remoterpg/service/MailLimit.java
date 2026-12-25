package se.eris.rrpg.remoterpg.service;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.Nullable;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * How many emails the server sends within a day, to everybody together and to one address, so that nobody can use up
 * what the mail service takes in a day, or have the server write to somebody without end.
 * <p>
 * Half of a day's emails are about users an admin has approved, the other half about everybody else, as anybody can
 * sign up. The second half of each is kept for the first one about each user who signed up more than a day ago, so that
 * many about a few users, or about users made for it, do not keep it from the others: an account at a provider can have
 * a new email address any time, but nobody has many users for long. Kept in this server's memory: a restart starts the
 * count anew.
 */
@Slf4j
final class MailLimit {

    /**
     * The most to one address: enough for {@link Users#MOST_ADDED_A_DAY} ways to sign in that are added and removed
     * again. Who also removes ways added before, or signs up anew, can get past it: whoever reads the address has been
     * told of the first ones by then.
     */
    static final int MOST_TO_ONE = 2 * Users.MOST_ADDED_A_DAY;
    private static final Duration DAY = Duration.ofDays(1);

    /** One email that counts: compared by identity, as two may go to one address at the same moment. */
    static final class Counted {
        private final String address;
        private final MailMessages.About about;
        private final Instant at;
        /** Whether it did not arrive, as far as is known: then the user has not been told by it. */
        private boolean failed;

        private Counted(String address, MailMessages.About about, Instant at) {
            this.address = address;
            this.about = about;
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
     * Counts an email to the address, about the user, that is about to be sent; null when it may not be sent now.
     */
    synchronized @Nullable Counted take(String address, MailMessages.About about) {
        Instant now = clock.instant();
        Instant since = now.minus(DAY);
        while (!counted.isEmpty() && !counted.getFirst().at.isAfter(since)) {
            counted.removeFirst();
        }
        boolean approved = about.approved();
        int share = approved ? most - most / 2 : most / 2;
        long used = counted.stream().filter(one -> one.about.approved() == approved).count();
        String whose = approved ? "approved users" : "users not approved";
        if (used >= share) {
            warn("No more emails about " + whose + " are sent for now: their half of RRPG_MAIL_MOST_A_DAY was sent "
                    + "within a day", now);
            return null;
        }
        if (counted.stream().filter(one -> one.address.equalsIgnoreCase(address)).count() >= MOST_TO_ONE) {
            warn("No more emails are sent to an address for now: it had its most within a day", now);
            return null;
        }
        if (used >= share - share / 2 && !isFirstOfOneHereForLong(about, since)) {
            warn("Only one email about each of the " + whose + " who signed up more than a day ago is sent for now: a "
                    + "quarter of RRPG_MAIL_MOST_A_DAY was sent within a day", now);
            return null;
        }
        Counted one = new Counted(address, about, now);
        counted.addLast(one);
        return one;
    }

    private boolean isFirstOfOneHereForLong(MailMessages.About about, Instant dayAgo) {
        return about.since().isBefore(dayAgo)
                && counted.stream().noneMatch(one -> !one.failed && one.about.userId().equals(about.userId()));
    }

    /** It did not arrive, but counts, as it may count at the mail server too. */
    synchronized void failed(Counted one) {
        one.failed = true;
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
