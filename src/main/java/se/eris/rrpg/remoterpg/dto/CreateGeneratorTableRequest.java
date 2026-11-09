package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record CreateGeneratorTableRequest(@NotBlank @Size(max = 100) String name) {
}
