package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.service.LibraryService;

import java.util.List;
import java.util.UUID;

/**
 * Labels to put on several pictures ({@code add}) and to take off them ({@code remove}): the image library's own by id,
 * and samples by key (none when left out).
 */
public record LibraryLabelsRequest(
        @NotNull @Size(max = LibraryService.MAX_BATCH) List<@NotNull UUID> imageIds,
        @Nullable @Size(max = LibraryService.MAX_BATCH) List<@NotNull @Size(max = 61) String> sampleKeys,
        @NotNull @Size(max = 100) List<@NotNull UUID> add,
        @NotNull @Size(max = 100) List<@NotNull UUID> remove) {
}
