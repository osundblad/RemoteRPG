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
 * sign up. The second half of each is kept for users who signed up more than a week ago, a few about each. So many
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
    /** How long ago a user must have signed up for the emails about them to go into the parts that are kept. */
    static final Duration HERE_FOR_LONG = Duration.ofDays(7);
    private static final Duration DAY = Duration.ofDays(1);

    /** The parts of a share, used up one after the other. */
    enum Part {
        /** The first half: about anybody, also those who signed up today. */
        OPEN(10, 6),
        /**
         * The second half. Never one only: a change is told at each of the user's addresses, mostly one or two, and
         * somebody else may read the first of them.
         */
        KEPT(3, 2);

        /** The most about one user; in the second half those of the first do not count. */
        final int mostAboutOne;
        /** How many of these may go to others of their addresses than the one of the oldest way. */
        private final int mostToLater;

        Part(int mostAboutOne, int mostToLater) {
            this.mostAboutOne = mostAboutOne;
            this.mostToLater = mostToLater;
        }

        static Part of(long used, int share) {
            return used < share - share / 2 ? OPEN : KEPT;
        }

        /**
         * Whether one more about a user is too many: one place is left for the news of a way that was added, and in the
         * first half a few for the address of the oldest way, so that many to later ones, which somebody else may have
         * added, do not keep it from there. In the second half only the order they are sent in puts it first.
         */
        boolean isFull(MailMessages.About about, List<MailMessages.About> before) {
            return before.size() >= (about.added() ? mostAboutOne : mostAboutOne - 1)
                    || !about.toOldest() && before.stream().filter(one -> !one.toOldest()).count() >= mostToLater;
        }
    }

    /** An email to be sent, which counts once however often it is tried: compared by identity. */
    static final class Email {
        private final String address;
        private final MailMessages.About about;
        /** When it was last tried; null before that. */
        private @Nullable Instant at;
        private Part part = Part.OPEN;
        /** Whether an attempt got to the mail server, where it may count. */
        private boolean reached;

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
        Part part = Part.of(used, share);
        if (part != Part.OPEN && !about.since().isBefore(now.minus(HERE_FOR_LONG))) {
            warn("Only emails about those of the " + whose + " who signed up more than a week ago are sent for now: "
                    + "a quarter of RRPG_MAIL_MOST_A_DAY was sent within a day", now);
            return false;
        }
        if (part.isFull(about, countedAbout(about, part))) {
            warn("No more emails about one of the " + whose + " are sent for now: they had their most within a day",
                    now);
            return false;
        }
        email.part = part;
        return true;
    }

    /** Those of the part that are about the same user. */
    private List<MailMessages.About> countedAbout(MailMessages.About about, Part part) {
        return counted.stream().filter(one -> one.part == part).map(one -> one.about)
                .filter(one -> one.userId().equals(about.userId())).toList();
    }

    /** The mail server got it, whatever it answered: from now on it counts. */
    synchronized void reached(Email email) {
        email.reached = true;
    }

    /** Counts it no longer, unless an earlier attempt got to the mail server: this one did not. */
    synchronized void giveBack(Email email) {
        if (!email.reached) {
            counted.remove(email);
        }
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
