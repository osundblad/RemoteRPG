package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.generator.TableJson;

import java.time.Instant;
import java.util.List;

/**
 * A table with what may not work when it is rolled (for example a {@code $[name]} no table answers to). A table still
 * to be fixed has no {@code table} but its uploaded text in {@code raw}, and why it cannot be used in {@code problem}.
 */
public record GeneratorTableDto(String name, TableJson table, List<String> warnings, Instant updatedAt, String raw,
                                String problem) {

    /** A usable table. */
    public GeneratorTableDto(String name, TableJson table, List<String> warnings, Instant updatedAt) {
        this(name, table, warnings, updatedAt, null, null);
    }
}
