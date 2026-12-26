package se.eris.rrpg.remoterpg.dto;

import java.util.List;

/** Pictures whose labels were changed together, as they are now: the image library's own, and the samples. */
public record LibraryLabeledDto(List<LibraryImageDto> images, List<SamplePictureDto> samples) {
}
