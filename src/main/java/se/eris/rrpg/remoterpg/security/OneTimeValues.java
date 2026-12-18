package se.eris.rrpg.remoterpg.security;

import jakarta.servlet.http.HttpSession;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.time.Clock;
import java.time.DateTimeException;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;

/**
 * A value kept in the HTTP session for one use, with the time it was kept: a sign-in started on the browser, say. It
 * is kept as a plain string (the value, a space, the epoch second), so a stored session never depends on a class of
 * ours.
 */
final class OneTimeValues {

    private OneTimeValues() {
    }

    /** A value taken from the session, and when it was kept there. */
    record Kept(String value, Instant at) {

        /** Whether it was kept longer ago than {@code maxAge}. */
        boolean olderThan(Duration maxAge, Clock clock) {
            return at.isBefore(clock.instant().minus(maxAge));
        }
    }

    /** Keeps the value in the session under the attribute, in place of one kept there before. */
    static void keep(HttpSession session, String attribute, String value, Clock clock) {
        session.setAttribute(attribute, value + " " + clock.instant().getEpochSecond());
    }

    /**
     * Takes the value kept in the session under the attribute: it is gone from the session after this, whatever it
     * held. Empty when there is no session, nothing was kept, or what was kept cannot be read.
     */
    static @NonNull Optional<Kept> take(@Nullable HttpSession session, String attribute) {
        if (session == null) {
            return Optional.empty();
        }
        Object kept = session.getAttribute(attribute);
        session.removeAttribute(attribute);
        if (!(kept instanceof String text) || text.lastIndexOf(' ') < 0) {
            return Optional.empty();
        }
        int space = text.lastIndexOf(' ');
        try {
            return Optional.of(new Kept(text.substring(0, space),
                    Instant.ofEpochSecond(Long.parseLong(text.substring(space + 1)))));
        } catch (NumberFormatException | DateTimeException e) {
            return Optional.empty();
        }
    }
}
