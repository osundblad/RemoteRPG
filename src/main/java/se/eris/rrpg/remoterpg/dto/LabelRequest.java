package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** A label's name, for creating or renaming one. */
public record LabelRequest(@NotBlank @Size(max = 50) String name) {
}
