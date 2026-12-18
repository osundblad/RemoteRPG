package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * At most one message to the admins about sign-ups per {@code interval} (see {@link SignUpNotices}): the first sign-up
 * after a quiet spell is told at once; those after it, until the interval has passed, wait and are told together
 * ({@link #due}), which starts the next interval. Kept in memory (one instance, see CLAUDE.md): a restart forgets the
 * waiting ones, who are still on the Users page.
 */
final class SignUpThrottle {

    private final Duration interval;
    private final Clock clock;
    private final List<Users.SignedUp> waiting = new ArrayList<>();
    /** Until when the admins were told last; nothing is told again before then. */
    private Instant quietUntil = Instant.MIN;

    SignUpThrottle(Duration interval, Clock clock) {
        this.interval = interval;
        this.clock = clock;
    }

    /** The sign-ups to tell of now: this one, after a quiet spell; else none, and it waits for {@link #due}. */
    synchronized @NonNull List<Users.SignedUp> offer(Users.SignedUp signUp) {
        Instant now = clock.instant();
        if (waiting.isEmpty() && !now.isBefore(quietUntil)) {
            quietUntil = now.plus(interval);
            return List.of(signUp);
        }
        waiting.add(signUp);
        return List.of();
    }

    /** Forgets a waiting sign-up of a user whose account has been deleted meanwhile: nobody is told of them. */
    synchronized void forget(UUID userId) {
        waiting.removeIf(signUp -> signUp.userId().equals(userId));
    }

    /** The waiting sign-ups to tell of together, once the interval since the admins were told last has passed. */
    synchronized List<Users.SignedUp> due() {
        Instant now = clock.instant();
        if (waiting.isEmpty() || now.isBefore(quietUntil)) {
            return List.of();
        }
        List<Users.SignedUp> due = List.copyOf(waiting);
        waiting.clear();
        quietUntil = now.plus(interval);
        return due;
    }
}
