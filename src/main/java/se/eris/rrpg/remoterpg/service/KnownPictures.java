package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.dto.PictureKind;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;

import java.util.HashMap;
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
    /** More than change while somebody looks at one, also when a campaign's duplicates are merged. */
    private static final int MAX_CHANGES = 20_000;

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
    /** The pictures whose type or uses transactions under way change, and how many do. */
    private final Map<UUID, Integer> changing = new HashMap<>();
    /** When pictures last began or ceased to change so, as numbers that grow: of the latest. */
    private final Map<UUID, Long> changes = new LinkedHashMap<>() {
        @Override
        protected boolean removeEldestEntry(Map.Entry<UUID, Long> eldest) {
            return size() > MAX_CHANGES;
        }
    };
    private long lastChange;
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

    /**
     * The transaction under way changes the picture's type, or puts another in its place: told before it commits, and
     * with {@code false} once memory has all of its changes, or none. Between, the type and what shows the
     * picture may be of two states.
     */
    public void changing(UUID imageId, boolean begins) {
        synchronized (kept) {
            if (begins) {
                changing.merge(imageId, 1, Integer::sum);
            } else {
                changing.computeIfPresent(imageId, (_, many) -> many > 1 ? many - 1 : null);
            }
            changes.remove(imageId); // so that it is the latest
            changes.put(imageId, ++lastChange);
        }
    }

    /**
     * When the picture last began or ceased to change so (0: not lately), or -1 while it does. What is read of the
     * picture is of one state when this is the same after as before, and not -1.
     */
    public long lastChange(UUID imageId) {
        synchronized (kept) {
            return changing.containsKey(imageId) ? -1 : changes.getOrDefault(imageId, 0L);
        }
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
