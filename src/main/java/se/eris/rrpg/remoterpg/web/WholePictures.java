package se.eris.rrpg.remoterpg.web;

import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.util.unit.DataSize;

import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.function.LongSupplier;

/**
 * The campaigns' pictures sent lately, whole, in memory: the players of a campaign fetch the same map and tokens one
 * after the other, and only the first of them makes the server read the picture from the database. At most
 * {@code rrpg.pictures.cache} of bytes are kept (64 MB unless set; 0 keeps none), those used longest ago let go
 * first, and a picture larger than a quarter of that is never kept. A picture's bytes never change, so nothing kept
 * goes stale; whoever serves a picture has checked first that its campaign still has it, so one deleted is not served
 * from here, and is let go in its turn.
 */
@Component
class WholePictures {

    /** How long a picture being read may take before another request may collect it instead (its reader left). */
    private static final long COLLECT_NANOS = 120_000_000_000L;

    private final long maxBytes;
    private final LongSupplier nanos;
    private final LinkedHashMap<UUID, byte[]> kept = new LinkedHashMap<>(64, 0.75f, true);
    private long keptBytes;
    /** The pictures being read into memory, with when that began: one request at a time collects a picture. */
    private final ConcurrentMap<UUID, Long> collecting = new ConcurrentHashMap<>();

    @Autowired
    WholePictures(@Value("${rrpg.pictures.cache:64MB}") DataSize max) {
        this(max.toBytes(), System::nanoTime);
    }

    WholePictures(long maxBytes, LongSupplier nanos) {
        this.maxBytes = maxBytes;
        this.nanos = nanos;
    }

    /** The picture's bytes when they are kept; they are not to be changed. */
    byte @Nullable [] of(UUID imageId) {
        synchronized (kept) {
            return kept.get(imageId);
        }
    }

    /**
     * What reads a picture of {@code size} bytes piece by piece, so that the picture is kept once all of it has been
     * read in order: {@code pieces} itself when the picture is too large to keep, or another request is reading it.
     */
    PictureStream.Pieces keeping(UUID imageId, int size, PictureStream.Pieces pieces) {
        if (size <= 0 || size > maxBytes / 4) {
            return pieces;
        }
        long now = nanos.getAsLong();
        Long began = collecting.get(imageId);
        if (began != null && now - began < COLLECT_NANOS) {
            return pieces;
        }
        collecting.put(imageId, now);
        byte[] whole = new byte[size];
        // How much of the picture is read so far; -1 once it is kept or given up
        int[] filled = {0};
        return (from, length) -> {
            byte[] piece = pieces.read(from, length);
            if (filled[0] < 0) {
                return piece;
            }
            if (piece == null || piece.length == 0 || from != filled[0] || piece.length > size - from) {
                // Gone, or not the next piece: not a whole picture
                filled[0] = -1;
                collecting.remove(imageId, now);
                return piece;
            }
            System.arraycopy(piece, 0, whole, from, piece.length);
            filled[0] += piece.length;
            if (filled[0] == size) {
                filled[0] = -1;
                // Unless it took so long that another request began to collect it
                if (collecting.remove(imageId, now)) {
                    keep(imageId, whole);
                }
            }
            return piece;
        };
    }

    private void keep(UUID imageId, byte[] whole) {
        synchronized (kept) {
            byte[] replaced = kept.put(imageId, whole);
            if (replaced != null) {
                keptBytes -= replaced.length;
            }
            keptBytes += whole.length;
            Iterator<byte[]> eldest = kept.values().iterator();
            while (keptBytes > maxBytes && eldest.hasNext()) {
                keptBytes -= eldest.next().length;
                eldest.remove();
            }
        }
    }

    /** How many bytes are kept, for tests. */
    long keptBytes() {
        synchronized (kept) {
            return keptBytes;
        }
    }
}
