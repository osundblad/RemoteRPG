package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.constraints.NotBlank;

import java.util.List;

/** Rolls {@code table} {@code times} times (1 by default), each roll starting with the given parameters. */
public record GeneratorRollRequest(@NotBlank String table, Integer times, List<String> parameters) {
}
