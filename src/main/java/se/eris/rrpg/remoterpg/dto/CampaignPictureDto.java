package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.domain.ImageType;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * A campaign's picture as its Pictures page shows it: what {@link ImageDto} tells, its width and height in pixels (null
 * when its header cannot be read), and everything of the campaign that shows it ({@code uses}, empty when nothing
 * does: the picture is unused, unless it is one of the app's own floor textures, which are never deleted).
 */
public record CampaignPictureDto(
        UUID id,
        String name,
        String folder,
        ImageType type,
        String contentType,
        Instant createdAt,
        String builtin,
        long size,
        UUID dataId,
        Integer width,
        Integer height,
        List<PictureUse> uses) {

    /** The picture {@code image}, {@code width} by {@code height} pixels, shown by {@code uses}. */
    public static @NonNull CampaignPictureDto of(ImageDto image, Integer width, Integer height, List<PictureUse> uses) {
        return new CampaignPictureDto(image.id(), image.name(), image.folder(), image.type(), image.contentType(),
                image.createdAt(), image.builtin(), image.size(), image.dataId(), width, height, List.copyOf(uses));
    }
}
