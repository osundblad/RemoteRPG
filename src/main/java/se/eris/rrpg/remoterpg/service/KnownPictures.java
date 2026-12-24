package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;

import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

/**
 * The campaigns' pictures that were asked about, kept in memory: that a campaign has a picture, and the picture's
 * content type, which never change while the picture is there. So putting a token, an object or a handout with a
 * picture on the board, and a browser asking whether the picture it keeps is still good, ask the database nothing
 * after the first time. Only that a picture is there is kept, never that it is not: a new picture is found when asked
 * about. Whoever deletes a picture says so ({@link #deleted}), and what is kept of its campaign is read again.
 */
@Component
public class KnownPictures {

    /** A campaign's pictures as known when {@code deletions} of its pictures had been told. */
    private record Known(long deletions, ConcurrentMap<UUID, String> contentTypes) {
    }

    private final StoredImageRepository images;
    private final ConcurrentMap<UUID, Known> byCampaign = new ConcurrentHashMap<>();
    /** How many times pictures of each campaign were deleted: what was read before the latest is not kept. */
    private final ConcurrentMap<UUID, Long> deletions = new ConcurrentHashMap<>();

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
        // Before the database is asked: a deletion that commits meanwhile makes what is read here not kept.
        long count = deletions.getOrDefault(sessionId, 0L);
        Known known = byCampaign.get(sessionId);
        if (known != null && known.deletions() == count) {
            String contentType = known.contentTypes().get(imageId);
            if (contentType != null) {
                return Optional.of(contentType);
            }
        }
        Optional<String> read = images.contentTypeOf(imageId, sessionId);
        read.ifPresent(contentType -> byCampaign.compute(sessionId, (_, kept) -> {
            Known current = kept != null && kept.deletions() == count ? kept
                    : new Known(count, new ConcurrentHashMap<>());
            current.contentTypes().put(imageId, contentType);
            return current;
        }));
        return read;
    }

    /**
     * Pictures of the campaign were deleted, or the campaign was, and that has committed: nothing kept of the
     * campaign's pictures counts any longer.
     */
    public void deleted(UUID sessionId) {
        deletions.merge(sessionId, 1L, Long::sum);
        byCampaign.remove(sessionId);
    }
}
