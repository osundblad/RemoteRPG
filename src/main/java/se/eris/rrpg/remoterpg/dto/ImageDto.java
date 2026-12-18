package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.StoredImage;

import java.time.Instant;
import java.util.UUID;

/**
 * Metadata about a stored image, without its bytes. {@code folder} is empty when the image is in no folder,
 * {@code builtin} tells which of the app's own floor textures it is (null for any other image). {@code size} is how
 * many bytes it shows, and {@code dataId} which of the campaign's bytes they are: pictures with the same bytes share
 * them, stored once (see {@link se.eris.rrpg.remoterpg.domain.ImageData}).
 */
public record ImageDto(
        UUID id,
        String name,
        String folder,
        ImageType type,
        String contentType,
        Instant createdAt,
        String builtin,
        long size,
        UUID dataId) {

    /** As stored, for the queries: see {@link StoredImage#type(ImageType, boolean)}. */
    public ImageDto(UUID id, String name, String folder, ImageType stored, boolean floor, String contentType,
                    Instant createdAt, String builtin, int size, UUID dataId) {
        this(id, name, folder, StoredImage.type(stored, floor), contentType, createdAt, builtin, size, dataId);
    }

    /** The picture, its bytes being {@code size} long. */
    public static @NonNull ImageDto from(StoredImage image, long size) {
        return new ImageDto(image.getId(), image.getName(), image.getFolder(), image.getType(), image.getContentType(),
                image.getCreatedAt(), image.getBuiltin(), size, image.getDataId());
    }
}
