package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.constraints.NotNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.service.LibraryService;

import java.util.List;
import java.util.UUID;

/**
 * Labels to put on several pictures ({@code add}) and to take off them ({@code remove}): the image library's own by id,
 * and samples by key (none when left out).
 */
public record LibraryLabelsRequest(
        @NotNull @ShortList(max = LibraryService.MAX_BATCH) List<UUID> imageIds,
        @Nullable @ShortList(max = LibraryService.MAX_BATCH, maxLength = 61) List<String> sampleKeys,
        @NotNull @ShortList(max = 100) List<UUID> add,
        @NotNull @ShortList(max = 100) List<UUID> remove) {
}
