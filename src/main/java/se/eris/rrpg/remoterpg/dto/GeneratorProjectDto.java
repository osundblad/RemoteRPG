package se.eris.rrpg.remoterpg.dto;

import java.time.Instant;
import java.util.UUID;

/** A table project; {@code mine} when the caller owns it, otherwise it is public and read only to them. */
public record GeneratorProjectDto(UUID id, String name, String description, boolean isPublic, String ownerName,
                                  boolean mine, long tableCount, long formCount, Instant updatedAt) {
}
