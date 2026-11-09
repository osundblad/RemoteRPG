package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.StoredImage;

import java.time.Instant;
import java.util.UUID;

/** Metadata about a stored image, without its bytes. {@code folder} is empty when the image is in no folder. */
public record ImageDto(
        UUID id,
        String name,
        String folder,
        ImageType type,
        String contentType,
        Instant createdAt) {

    public static ImageDto from(StoredImage image) {
        return new ImageDto(image.getId(), image.getName(), image.getFolder(), image.getType(), image.getContentType(),
                image.getCreatedAt());
    }
}
