package se.eris.rrpg.remoterpg.service;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** A roll refused for the variables given with it: one is missing, or they cannot be read. */
@SuppressWarnings("serial") // never serialized: it is answered as an error and dropped
public class RollVariablesException extends ResponseStatusException {

    /** The field of the roll request that is at fault. */
    public static final String FIELD = "variables";

    RollVariablesException(String message) {
        super(HttpStatus.BAD_REQUEST, message);
    }
}
