package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.web.server.ResponseStatusException;

import java.util.UUID;

/**
 * A roll that was not made, as it came too fast or its dice cannot be rolled. It leaves the board as it was, so whoever
 * asked for it does not need to load that again, as after other refused commands.
 */
@SuppressWarnings("serial") // never serialized: it is answered as an error and dropped
public class RollRefusedException extends ResponseStatusException {

    private final @Nullable UUID rollId;

    public RollRefusedException(HttpStatus status, String message) {
        this(status, message, null, null);
    }

    /** A roll refused because of one of the server's limits, in its words. */
    RollRefusedException(LimitReachedException limit) {
        this(limit.getStatusCode(), limit.getReason(), limit, null);
    }

    private RollRefusedException(HttpStatusCode status, @Nullable String message, @Nullable Throwable cause,
                                 @Nullable UUID rollId) {
        super(status, message, cause);
        this.rollId = rollId;
    }

    /** The same refusal, of the roll its client gave this id; null when it gave none. */
    public RollRefusedException of(@Nullable UUID rollId) {
        return new RollRefusedException(getStatusCode(), getReason(), getCause(), rollId);
    }

    /** The id the client gave the roll, or null. */
    public @Nullable UUID rollId() {
        return rollId;
    }
}
