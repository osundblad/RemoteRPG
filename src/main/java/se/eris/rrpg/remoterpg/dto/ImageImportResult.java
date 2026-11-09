package se.eris.rrpg.remoterpg.dto;

import java.util.List;

/** The images an image library import stored, and how many files in it were left out for not being images. */
public record ImageImportResult(List<ImageDto> images, int skipped) {
}
