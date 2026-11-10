package se.eris.rrpg.remoterpg.dto;

import java.time.Instant;
import java.util.List;

/** A form of a table project; {@code warnings} are tags that will not roll as they are. */
public record GeneratorFormDto(String name, String content, List<String> warnings, Instant updatedAt) {
}
