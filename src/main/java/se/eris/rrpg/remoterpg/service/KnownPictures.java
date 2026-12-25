package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * The campaigns' pictures that were asked about, kept in memory: that a campaign has a picture, and the picture's
 * content type, which never change while the picture is there. So putting a token, an object or a handout with a
 * picture on the board, and a browser asking whether the picture it keeps is still good, ask the database nothing
 * after the first time. Only that a picture is there is kept, never that it is not: a new picture is found when asked
 * about. Whoever deletes a picture says so ({@link #deleted}), and what is kept of its campaign is read again. The
 * {@value #MAX_KEPT} asked about last are kept, of all campaigns together.
 */
@Component
public class KnownPictures {

    /** How many pictures are kept: some 200 bytes each. */
    static final int MAX_KEPT = 20_000;

    private record Picture(UUID sessionId, UUID imageId) {
    }

    private final StoredImageRepository images;
    /** The content types of the pictures, the one asked about longest ago first. */
    private final Map<Picture, String> kept = new LinkedHashMap<>(16, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<Picture, String> eldest) {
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
        return imageId != null && contentTypeOf(sessionId, imageId).isPresent();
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
        Picture picture = new Picture(sessionId, imageId);
        long before;
        synchronized (kept) {
            String contentType = kept.get(picture);
            if (contentType != null) {
                return Optional.of(contentType);
            }
            before = deletions;
        }
        Optional<String> read = images.contentTypeOf(imageId, sessionId);
        read.ifPresent(contentType -> {
            synchronized (kept) {
                if (deletions == before) { // else it may be of those deleted since
                    kept.put(picture, contentType);
                }
            }
        });
        return read;
    }

    /**
     * Pictures of the campaign were deleted, or the campaign was, and that has committed: nothing kept of the
     * campaign's pictures counts any longer.
     */
    public void deleted(UUID sessionId) {
        synchronized (kept) {
            deletions++;
            kept.keySet().removeIf(picture -> picture.sessionId().equals(sessionId));
        }
    }
}
