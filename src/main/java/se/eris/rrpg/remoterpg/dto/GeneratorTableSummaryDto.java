package se.eris.rrpg.remoterpg.dto;

import java.time.Instant;

/** A table in the project's list; {@code problem} says why it cannot be used yet, or is null. */
public record GeneratorTableSummaryDto(String name, Instant updatedAt, String problem) {
}
