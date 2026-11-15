package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.constraints.NotBlank;

import java.util.List;

/**
 * Rolls {@code table} {@code times} times (1 by default), each roll starting with the given parameters and with the
 * variables {@code name=expression, ...} (evaluated in order for every roll, so {@code STO=nd(3,6)} differs per roll).
 */
public record GeneratorRollRequest(@NotBlank String table, Integer times, List<String> parameters, String variables) {

    public GeneratorRollRequest(String table, Integer times, List<String> parameters) {
        this(table, times, parameters, null);
    }
}
