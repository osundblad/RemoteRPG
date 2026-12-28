package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.constraints.NotNull;

import java.util.List;
import java.util.UUID;

/** Pictures of a campaign to delete at once, those nothing shows (the Pictures page's Delete unused). */
public record DeleteImagesRequest(
        @NotNull @ShortList(max = 10_000) List<UUID> ids) {
}
