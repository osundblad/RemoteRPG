package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.ImageDataRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.List;
import java.util.Set;
import java.util.UUID;

/**
 * A campaign's picture: one of its images, which the GM chooses (a map's picture, or one uploaded or from the
 * library), shown with the campaign on the home page of everybody in it.
 */
@Service
@Transactional
public class CampaignPicture {

    private final GameSessionRepository sessions;
    private final ParticipantRepository participants;
    private final StoredImageRepository images;
    private final ImageDataRepository imageData;

    public CampaignPicture(GameSessionRepository sessions, ParticipantRepository participants,
                           StoredImageRepository images, ImageDataRepository imageData) {
        this.sessions = sessions;
        this.participants = participants;
        this.images = images;
        this.imageData = imageData;
    }

    /** A campaign's picture as the home page gets it: the image, of the campaign, and its content type. */
    public record Picture(UUID imageId, UUID sessionId, String contentType) {
    }

    /**
     * GM: makes one of the campaign's images its picture, or with null takes it away; everybody gets the settings
     * with it. An image of another campaign, or none, is refused.
     */
    public BoardEvent update(ParticipantPrincipal actor, UUID sessionId, @Nullable UUID imageId) {
        Authorization.requireGm(actor, sessionId);
        GameSession session = sessions.require(sessionId);
        if (imageId != null && !images.existsByIdAndSessionId(imageId, sessionId)) {
            throw Errors.badRequest("That picture is not one of the campaign's");
        }
        session.setRules(session.getRules().withCampaignImageId(imageId));
        sessions.save(session);
        return BoardEvent.settingsChanged(BoardSettings.settingsOf(session));
    }

    /**
     * The picture of the campaign of a participant the caller is: one of this browser's campaign logins
     * ({@code logins}), or one of the signed-in user's own ({@code userId}, null for none). As committed, without
     * reading the campaign into memory: the home page asks for one per campaign it lists. Not found for anybody else,
     * and for a campaign without a picture. Unlike the campaign's own images, it is served whatever map uses it: the
     * GM chose it to be seen.
     */
    @Transactional(readOnly = true)
    public @NonNull Picture of(List<ParticipantPrincipal> logins, @Nullable UUID userId, UUID participantId) {
        Participant participant = participants.findCommitted(Set.of(participantId)).get(participantId);
        boolean mine = participant != null && (logins.stream().anyMatch(login ->
                login.participantId().equals(participantId) && login.sessionId().equals(participant.getSessionId()))
                || userId != null && userId.equals(participant.getUserId()));
        if (!mine) {
            throw Errors.notFound("Not your campaign");
        }
        UUID sessionId = participant.getSessionId();
        GameSession session = sessions.findCommitted(Set.of(sessionId)).get(sessionId);
        UUID imageId = session == null ? null : session.getRules().campaignImageId();
        if (imageId == null) {
            throw Errors.notFound("The campaign has no picture");
        }
        String contentType = images.contentTypeOf(imageId, sessionId)
                .orElseThrow(() -> Errors.notFound("The campaign has no picture"));
        return new Picture(imageId, sessionId, contentType);
    }

    /** The bytes of a picture {@link #of} found. */
    @Transactional(readOnly = true)
    public byte @NonNull [] data(Picture picture) {
        return imageData.bytesOf(picture.imageId(), picture.sessionId())
                .orElseThrow(() -> Errors.notFound("The campaign has no picture"));
    }
}
