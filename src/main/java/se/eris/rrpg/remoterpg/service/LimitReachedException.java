package se.eris.rrpg.remoterpg.service;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/**
 * Something refused for one of the server's limits ({@link Limit}). The page is told that it was, so that it asks for
 * the limits again: it let the thing through by one that may have been changed since.
 */
@SuppressWarnings("serial") // never serialized: it is answered as an error and dropped
public class LimitReachedException extends ResponseStatusException {

    LimitReachedException(HttpStatus status, String message) {
        super(status, message);
    }

    /** Whether {@code refusal} is for a limit: it is one of these, or a refusal of another kind because of one. */
    public static boolean in(ResponseStatusException refusal) {
        return refusal instanceof LimitReachedException || refusal.getCause() instanceof LimitReachedException;
    }
}
