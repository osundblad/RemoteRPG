package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.ImageData;
import se.eris.rrpg.remoterpg.repository.ImageDataRepository;

import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * The width and height of the campaigns' pictures, for the Pictures page: read from the header of their bytes
 * ({@link ImageService#dimensions}) the first time they are asked for, and kept in memory from then on, as the bytes of
 * a picture never change once stored ({@link ImageData}). Nothing is stored in the database, so after a restart the
 * first listing of a campaign reads its pictures' headers again: the start of each picture's bytes, and all of them
 * only for a picture whose header is not in its start (a JPEG with a large preview or color profile in front).
 */
@Component
public class ImageDimensions {

    /** How much of a picture is read first: enough for the header of every PNG, GIF and WebP, and most JPEGs. */
    static final int START_LENGTH = 64 * 1024;
    /** How many pictures' starts one query reads. */
    private static final int BATCH = 200;

    /** A picture's width and height in pixels. */
    public record Dimensions(int width, int height) {
    }

    private final ImageDataRepository imageData;
    /** What is known of the bytes measured so far, by their id: empty when their size cannot be read. */
    private final Map<UUID, Optional<Dimensions>> known = new ConcurrentHashMap<>();

    public ImageDimensions(ImageDataRepository imageData) {
        this.imageData = imageData;
    }

    /** The width and height of each of these bytes that can be measured, by their id; the others are left out. */
    public Map<UUID, Dimensions> of(Collection<UUID> dataIds) {
        List<UUID> unknown = dataIds.stream().filter(id -> id != null && !known.containsKey(id)).distinct().toList();
        for (int from = 0; from < unknown.size(); from += BATCH) {
            List<UUID> batch = unknown.subList(from, Math.min(from + BATCH, unknown.size()));
            for (Object[] row : imageData.startsOf(batch, START_LENGTH)) {
                UUID id = (UUID) row[0];
                int size = ((Number) row[1]).intValue();
                known.put(id, Optional.ofNullable(measured((byte[]) row[2], size, id)));
            }
        }
        Map<UUID, Dimensions> found = new HashMap<>();
        for (UUID id : dataIds) {
            Optional<Dimensions> dimensions = id == null ? Optional.empty() : known.getOrDefault(id, Optional.empty());
            dimensions.ifPresent(d -> found.put(id, d));
        }
        return found;
    }

    /** What the start of the bytes tells, or else all of them when there are more. */
    private @Nullable Dimensions measured(byte[] start, int size, UUID id) {
        int[] read = ImageService.dimensions(start);
        if (read == null && size > start.length) {
            read = imageData.bytesById(id).map(ImageService::dimensions).orElse(null);
        }
        return read == null ? null : new Dimensions(read[0], read[1]);
    }
}
