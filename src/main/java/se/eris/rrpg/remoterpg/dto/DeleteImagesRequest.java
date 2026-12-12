package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.util.List;
import java.util.UUID;

/** Pictures of a campaign to delete at once, those nothing shows (the Pictures page's Delete unused). */
public record DeleteImagesRequest(
        @NotNull @Size(max = 10_000) List<@NotNull UUID> ids) {
}
