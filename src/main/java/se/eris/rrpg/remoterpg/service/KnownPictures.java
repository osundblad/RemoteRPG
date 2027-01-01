package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.dto.PictureKind;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * The campaigns' pictures that were asked about, kept in memory: that a campaign has a picture, and the picture's
 * content type and type, which change only when a smaller picture takes its place ({@link ImageService#makeSmaller}). So putting a token, an object or a handout with a
 * picture on the board, and a browser asking whether the picture it keeps is still good, ask the database nothing
 * after the first time. Only that a picture is there is kept, never that it is not: a new picture is found when asked
 * about. Whoever deletes a picture, or changes its type, says so ({@link #deleted}), and what is kept of its campaign is read again. The
 * {@value #MAX_KEPT} asked about last are kept, of all campaigns together.
 */
@Component
public class KnownPictures {

    /** How many pictures are kept: some 200 bytes each. */
    static final int MAX_KEPT = 20_000;

    private record Picture(UUID sessionId, UUID imageId) {
    }

    private final StoredImageRepository images;
    /** What is known of the pictures, the one asked about longest ago first. */
    private final Map<Picture, PictureKind> kept = new LinkedHashMap<>(16, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<Picture, PictureKind> eldest) {
            return size() > MAX_KEPT;
        }
    };
    /** How many times pictures were deleted: what was read before the latest is not kept. */
    private long deletions;

    public KnownPictures(StoredImageRepository images) {
        this.images = images;
    }

    /** Whether the campaign has the picture (none, null, it has not). */
    public boolean has(UUID sessionId, @Nullable UUID imageId) {
        return imageId != null && kindOf(sessionId, imageId).isPresent();
    }

    /**
     * Whether the campaign has the picture (none, null, it has not), asked of the database each time: for the rare
     * check that is to hold even if a picture went without {@link #deleted} being told.
     */
    public boolean stored(UUID sessionId, @Nullable UUID imageId) {
        return imageId != null && images.existsByIdAndSessionId(imageId, sessionId);
    }

    /** The content type of the campaign's picture; empty when the campaign has no such picture. */
    public Optional<String> contentTypeOf(UUID sessionId, UUID imageId) {
        return kindOf(sessionId, imageId).map(PictureKind::contentType);
    }

    /** Whether the campaign has the picture, as one to lie under what is on a map: a background, or a floor's. */
    public boolean isBackground(UUID sessionId, UUID imageId) {
        return kindOf(sessionId, imageId).filter(kind -> kind.stored() == ImageType.BACKGROUND).isPresent();
    }

    /** Whether the campaign has the picture, as one for tokens. */
    public boolean isForTokens(UUID sessionId, UUID imageId) {
        return kindOf(sessionId, imageId).filter(kind -> kind.stored() == ImageType.TOKEN).isPresent();
    }

    private Optional<PictureKind> kindOf(UUID sessionId, UUID imageId) {
        Picture picture = new Picture(sessionId, imageId);
        long before;
        synchronized (kept) {
            PictureKind kind = kept.get(picture);
            if (kind != null) {
                return Optional.of(kind);
            }
            before = deletions;
        }
        Optional<PictureKind> read = images.kindOf(imageId, sessionId);
        read.ifPresent(kind -> {
            synchronized (kept) {
                if (deletions == before) { // else it may be of those deleted since
                    kept.put(picture, kind);
                }
            }
        });
        return read;
    }

    /**
     * Pictures of the campaign were deleted or got another type, or the campaign was deleted, and that has committed: nothing kept of the
     * campaign's pictures counts any longer.
     */
    public void deleted(UUID sessionId) {
        synchronized (kept) {
            deletions++;
            kept.keySet().removeIf(picture -> picture.sessionId().equals(sessionId));
        }
    }
}
