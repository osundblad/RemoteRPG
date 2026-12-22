package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import se.eris.rrpg.remoterpg.service.LibraryService;

import java.util.List;
import java.util.UUID;

/** Several pictures of the image library, to move to the trash, restore, or delete for good at once. */
public record LibraryImagesRequest(
        @NotEmpty @Size(max = LibraryService.MAX_BATCH) List<@NotNull UUID> ids) {
}
