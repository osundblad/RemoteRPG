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
 * Half of a day's emails are about users an admin has approved, the other half about everybody else, as anybody can
 * sign up. The second half of each is kept for users who signed up more than a day ago, a few about each, so that many
 * about a few users, or about users made for it, do not keep it from the others: an account at a provider can have a
 * new email address any time, but it takes many accounts to have many users. Kept in this server's memory: a restart
 * starts the count anew.
 */
@Slf4j
final class MailLimit {

    /**
     * The most to one address: enough for {@link Users#MOST_ADDED_A_DAY} ways to sign in that are added and removed
     * again. Who also removes ways added before, or signs up anew, can get past it: whoever reads the address has been
     * told of the first ones by then.
     */
    static final int MOST_TO_ONE = 2 * Users.MOST_ADDED_A_DAY;
    /** The most about one user in the second half: a change is told at each of their addresses, mostly one or two. */
    static final int MOST_ABOUT_ONE = 3;
    private static final Duration DAY = Duration.ofDays(1);

    /** An email to be sent, which counts once however often it is tried: compared by identity. */
    static final class Email {
        private final String address;
        private final MailMessages.About about;
        /** When it was last tried; null while it does not count. */
        private @Nullable Instant at;

        Email(String address, MailMessages.About about) {
            this.address = address;
            this.about = about;
        }
    }

    private final int most;
    private final Clock clock;
    /** Those last tried within the day: {@link #most} at most. */
    private final Deque<Email> counted = new ArrayDeque<>();
    /** When each warning was last given. */
    private final Map<String, Instant> warnedAt = new HashMap<>();

    MailLimit(int most, Clock clock) {
        this.most = most;
        this.clock = clock;
    }

    /** Counts the email, which is about to be sent or tried again; false when it may not be sent now. */
    synchronized boolean take(Email email) {
        Instant now = clock.instant();
        Instant dayAgo = now.minus(DAY);
        counted.removeIf(one -> !one.at.isAfter(dayAgo));
        if (!counted.remove(email) && !hasRoom(email, now, dayAgo)) {
            return false;
        }
        email.at = now;
        counted.addLast(email);
        return true;
    }

    private boolean hasRoom(Email email, Instant now, Instant dayAgo) {
        MailMessages.About about = email.about;
        int share = about.approved() ? most - most / 2 : most / 2;
        long used = counted.stream().filter(one -> one.about.approved() == about.approved()).count();
        String whose = about.approved() ? "approved users" : "users not approved";
        if (used >= share) {
            warn("No more emails about " + whose + " are sent for now: their half of RRPG_MAIL_MOST_A_DAY was sent "
                    + "within a day", now);
            return false;
        }
        if (counted.stream().filter(one -> one.address.equalsIgnoreCase(email.address)).count() >= MOST_TO_ONE) {
            warn("No more emails are sent to an address for now: it had its most within a day", now);
            return false;
        }
        if (used >= share - share / 2 && !(about.since().isBefore(dayAgo) && countAbout(about) < MOST_ABOUT_ONE)) {
            warn("Only a few emails about each of the " + whose + " who signed up more than a day ago are sent for "
                    + "now: a quarter of RRPG_MAIL_MOST_A_DAY was sent within a day", now);
            return false;
        }
        return true;
    }

    private long countAbout(MailMessages.About about) {
        return counted.stream().filter(one -> one.about.userId().equals(about.userId())).count();
    }

    /** Counts it no longer: the mail server never got it. */
    synchronized void giveBack(Email email) {
        counted.remove(email);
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
