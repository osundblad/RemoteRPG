package se.eris.rrpg.remoterpg.service;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/**
 * A roll that was not made, as it came too fast or its dice cannot be rolled. It leaves the board as it was, so whoever
 * asked for it does not need to load that again, as after other refused commands.
 */
@SuppressWarnings("serial") // never serialized: it is answered as an error and dropped
public class RollRefusedException extends ResponseStatusException {

    public RollRefusedException(HttpStatus status, String message) {
        super(status, message);
    }
}
