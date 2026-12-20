package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.constraints.NotNull;
import se.eris.rrpg.remoterpg.domain.ImageType;

/** A sample picture to use in a campaign, by its key, and what for (an object, a token or a map's background). */
public record FromSampleRequest(@NotNull String key, @NotNull ImageType type) {
}
