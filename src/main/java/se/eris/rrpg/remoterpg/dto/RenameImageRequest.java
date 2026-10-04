package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** A new name for a stored image. */
public record RenameImageRequest(
        @NotBlank @Size(max = 100) String name) {
}
