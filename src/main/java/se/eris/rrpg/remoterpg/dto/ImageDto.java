package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.StoredImage;

import java.time.Instant;
import java.util.UUID;

/** Metadata about a stored image, without its bytes. {@code folder} is empty when the image is in no folder,
 * {@code builtin} tells which of the app's own floor textures it is (null for any other image). */
public record ImageDto(
        UUID id,
        String name,
        String folder,
        ImageType type,
        String contentType,
        Instant createdAt,
        String builtin) {

    /** As stored, for the queries: see {@link StoredImage#type(ImageType, boolean)}. */
    public ImageDto(UUID id, String name, String folder, ImageType stored, boolean floor, String contentType,
                    Instant createdAt, String builtin) {
        this(id, name, folder, StoredImage.type(stored, floor), contentType, createdAt, builtin);
    }

    public static ImageDto from(StoredImage image) {
        return new ImageDto(image.getId(), image.getName(), image.getFolder(), image.getType(), image.getContentType(),
                image.getCreatedAt(), image.getBuiltin());
    }
}
