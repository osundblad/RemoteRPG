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
    /** The most about one user to the address of their oldest way, in the first half of a share. */
    static final int MOST_TO_OLDEST = 10;
    /** The most about one user to their other addresses, in the first half of a share. */
    static final int MOST_TO_LATER = 6;
    /**
     * The most about one user, past those, that tell whoever has a way that it is gone, in the first half: as many as
     * can be removed in a day of those that were there for one, which all were there at the same time.
     */
    static final int MOST_GONE = Users.MOST_WAYS;
    /** The most about one user in the second half of a share. */
    static final int MOST_KEPT = 3;
    private static final Duration DAY = Duration.ofDays(1);

    /** The parts of a share, used up one after the other; in the second those of the first do not count. */
    enum Part {
        /** The first half: about anybody, also those who signed up today. */
        OPEN,
        /**
         * The second half: a few about each user. Never one only: a change is told at each of the user's addresses,
         * mostly one or two, and somebody else may read the first of them.
         */
        KEPT;

        static Part of(long used, int share) {
            return used < share - share / 2 ? OPEN : KEPT;
        }

        /**
         * The place there is for one more about a user who had these before; null when there is none. Somebody else may
         * have added the later ways, so many emails to those neither keep one from the address of the oldest way, nor
         * from that of a way that is gone. In the second half only the order they are sent in puts the oldest first.
         */
        @Nullable Place placeFor(MailMessages.About about, List<Place> before) {
            long toOldest = before.stream().filter(place -> place == Place.TO_OLDEST).count();
            long toLater = before.stream().filter(place -> place == Place.TO_LATER).count();
            // One is left for the news of a way that was added
            int left = about.added() ? 0 : 1;
            boolean free = switch (this) {
                case OPEN -> about.toOldest() ? toOldest < MOST_TO_OLDEST - left : toLater < MOST_TO_LATER;
                case KEPT -> toOldest + toLater < MOST_KEPT - left && (about.toOldest() || toLater < MOST_KEPT - 1);
            };
            if (free) {
                return about.toOldest() ? Place.TO_OLDEST : Place.TO_LATER;
            }
            return this == OPEN && about.gone() && before.size() - toOldest - toLater < MOST_GONE ? Place.GONE : null;
        }
    }

    /** What an email about a user counts as, among those about them. */
    enum Place {
        TO_OLDEST, TO_LATER, GONE
    }

    /** An email to be sent, which counts once however often it is tried: compared by identity. */
    static final class Email {
        private final String address;
        private final MailMessages.About about;
        /** When it was last tried; null before that. */
        private @Nullable Instant at;
        /** When it was first to be sent; null before that. */
        private @Nullable Instant first;
        private Part part = Part.OPEN;
        private Place place = Place.TO_OLDEST;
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
        if (email.first == null) {
            email.first = now;
        }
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
        Place place = part.placeFor(about, placesOf(about, part, dayAgo));
        if (place == null) {
            warn("No more emails about one of the " + whose + " are sent for now: they had their most within a day",
                    now);
            return false;
        }
        email.part = part;
        email.place = place;
        return true;
    }

    /**
     * Those of the part that are about the same user. News that a way is gone has its place for a day from when it was
     * first to be sent, however late it got the place or was tried again: only so many are gone in a day
     * ({@link #MOST_GONE}), so there is one for each.
     */
    private List<Place> placesOf(MailMessages.About about, Part part, Instant dayAgo) {
        return counted.stream().filter(one -> one.part == part && one.about.userId().equals(about.userId())
                        && (one.place != Place.GONE || one.first.isAfter(dayAgo)))
                .map(one -> one.place).toList();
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
