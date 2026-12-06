package se.eris.rrpg.remoterpg.dto;

import java.util.List;

/**
 * The images an image library import stored, how many files in it were left out for not being images, and how many
 * were pictures the campaign has already (the same bytes under the same name), which were not added again.
 */
public record ImageImportResult(List<ImageDto> images, int skipped, int existing) {
}
