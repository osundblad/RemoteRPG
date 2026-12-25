package se.eris.rrpg.remoterpg.security;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.session.SessionIdGenerator;
import org.springframework.session.UuidSessionIdGenerator;

import java.util.function.Supplier;

/**
 * The ids of new HTTP sessions, as Spring Session makes them (a UUID); or, while {@link #being} runs, the id given
 * there: so that a session read from the database again to be written ({@link KeptSessionRepository}) takes the new
 * id its request was told already, not another.
 */
public final class NextSessionId implements SessionIdGenerator {

    private final ThreadLocal<@Nullable String> next = new ThreadLocal<>();

    @Override
    public @NonNull String generate() {
        String given = next.get();
        return given != null ? given : UuidSessionIdGenerator.getInstance().generate();
    }

    /** Runs the work, in which the next id made on this thread is {@code id}. */
    <T> T being(String id, Supplier<T> work) {
        next.set(id);
        try {
            return work.get();
        } finally {
            next.remove();
        }
    }
}
