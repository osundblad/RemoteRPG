package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** The sample set to add to a table project, by name (see {@link SampleSetDto}). */
public record SampleSetRequest(@NotBlank @Size(max = 100) String name) {
}
