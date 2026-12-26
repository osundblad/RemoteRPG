package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.List;
import java.util.UUID;

/**
 * What became of a picture uploaded to the image library: {@code added} as a new one, or found there already, among its
 * own pictures ({@code image}) or as a sample ({@code sample}), the other being null. {@code labelsPut} are the labels
 * this upload put on it, which one found already may have had before: what an Undo takes off again. {@code addedMsAgo}
 * is how long ago, in milliseconds, one found among the library's own was added: a page that got no answer when it sent
 * the picture before tells by it whether it was added by that.
 */
public record LibraryUploadedDto(boolean added, @Nullable LibraryImageDto image, @Nullable SamplePictureDto sample,
                                 List<UUID> labelsPut, @Nullable Long addedMsAgo) {
}
