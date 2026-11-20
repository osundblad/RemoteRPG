package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.util.List;

/**
 * Rolls {@code table} {@code times} times (1 by default), each roll starting with the given parameters and with the
 * variables {@code name=expression, ...}: evaluated in order once, so every roll gets the same values; what a roll
 * sets stays in it and is not seen by the next one. Both are typed by hand, so the limits are far beyond what anyone
 * types and only keep a request from making the server evaluate without end.
 */
public record GeneratorRollRequest(@NotBlank String table, Integer times,
                                   @Size(max = MAX_PARAMETERS) List<@Size(max = MAX_TEXT) String> parameters,
                                   @Size(max = MAX_TEXT) String variables) {

    /** The most parameters a roll may be given. */
    public static final int MAX_PARAMETERS = 100;
    /** The longest a parameter, or all the variables together, may be. */
    public static final int MAX_TEXT = 10_000;

    public GeneratorRollRequest(String table, Integer times, List<String> parameters) {
        this(table, times, parameters, null);
    }
}
