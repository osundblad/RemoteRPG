package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.constraints.NotNull;
import se.eris.rrpg.remoterpg.domain.ImageType;

import java.util.UUID;

/** A library image to use in a campaign, and what for (an object, a token or a map's background). */
public record FromLibraryRequest(@NotNull UUID libraryImageId, @NotNull ImageType type) {
}
