package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import se.eris.rrpg.remoterpg.service.LibraryService;

import java.util.List;
import java.util.UUID;

/** Labels to put on several pictures of the image library ({@code add}) and to take off them ({@code remove}). */
public record LibraryLabelsRequest(
        @NotEmpty @Size(max = LibraryService.MAX_BATCH) List<@NotNull UUID> imageIds,
        @NotNull @Size(max = 100) List<@NotNull UUID> add,
        @NotNull @Size(max = 100) List<@NotNull UUID> remove) {
}
