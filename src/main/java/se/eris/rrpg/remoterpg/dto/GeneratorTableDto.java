package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.generator.TableJson;

import java.time.Instant;
import java.util.List;

/** A table with what may not work when it is rolled (for example a {@code [name]} no table answers to). */
public record GeneratorTableDto(String name, TableJson table, List<String> warnings, Instant updatedAt) {
}
