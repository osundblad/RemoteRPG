package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.dto.CampaignPictureDto;
import se.eris.rrpg.remoterpg.dto.CampaignPicturesDto;
import se.eris.rrpg.remoterpg.dto.ImageDto;
import se.eris.rrpg.remoterpg.dto.PictureUse;
import se.eris.rrpg.remoterpg.dto.PicturesSummary;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.ImageDataRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * A campaign's pictures as its Pictures page shows them (the caller has checked who may see them): each with its width
 * and height ({@link ImageDimensions}) and what of the campaign shows it ({@link ImageReferences#all}), and the same in
 * numbers for the Campaign page. Read-only: what is committed is read, and no campaign's turn is taken, so the play
 * goes on while the page loads; deleting checks again what shows a picture ({@link ImageService#deleteAllUnused}).
 */
@Service
@Transactional(readOnly = true)
public class CampaignPictures {

    private final StoredImageRepository images;
    private final ImageDataRepository imageData;
    private final ImageReferences references;
    private final ImageDimensions dimensions;
    private final GameSessionRepository sessions;

    public CampaignPictures(StoredImageRepository images, ImageDataRepository imageData, ImageReferences references,
                            ImageDimensions dimensions, GameSessionRepository sessions) {
        this.images = images;
        this.imageData = imageData;
        this.references = references;
        this.dimensions = dimensions;
        this.sessions = sessions;
    }

    /** The campaign's pictures, newest first, with its name. */
    public @NonNull CampaignPicturesDto pictures(UUID sessionId) {
        GameSession session = sessions.require(sessionId);
        List<ImageDto> listed = images.describeNewestFirstBySessionId(sessionId);
        Map<UUID, List<PictureUse>> uses = references.all(sessionId);
        Map<UUID, ImageDimensions.Dimensions> measured = dimensions.of(listed.stream().map(ImageDto::dataId).toList());
        return new CampaignPicturesDto(session.getName(), session.getRules().tokenPictureSize(),
                listed.stream().map(image -> {
            ImageDimensions.Dimensions size = image.dataId() == null ? null : measured.get(image.dataId());
            return CampaignPictureDto.of(image, size == null ? null : size.width(), size == null ? null : size.height(),
                    uses.getOrDefault(image.id(), List.of()));
        }).toList());
    }

    /** How many pictures the campaign has, how many of them are unused, and how many bytes they take up. */
    public @NonNull PicturesSummary summary(UUID sessionId) {
        sessions.require(sessionId);
        List<ImageDto> listed = images.describeNewestFirstBySessionId(sessionId);
        Map<UUID, List<PictureUse>> uses = references.all(sessionId);
        int unused = (int) listed.stream()
                .filter(image -> image.builtin() == null && !uses.containsKey(image.id()))
                .count();
        return new PicturesSummary(listed.size(), unused, imageData.totalSizeBySessionId(sessionId));
    }
}
