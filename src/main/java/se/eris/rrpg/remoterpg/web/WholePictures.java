package se.eris.rrpg.remoterpg.web;

import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.util.unit.DataSize;

import java.util.Arrays;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.function.LongSupplier;

/**
 * The campaigns' pictures sent lately, whole, in memory: the players of a campaign fetch the same map and tokens one
 * after the other, and only the first of them makes the server read the picture from the database. At most
 * {@code rrpg.pictures.cache} of bytes are kept (64 MB unless set; 0 keeps none), those used longest ago let go
 * first, and a picture larger than a quarter of that is never kept. A picture's bytes never change, so nothing kept
 * goes stale; whoever serves a picture has checked first that its campaign still has it, so one deleted is not served
 * from here, and is let go in its turn. The pictures being read into memory take half as much more at most: one there
 * is no room for is sent as it is read, and not kept.
 */
@Component
class WholePictures {

    /** How long a picture being read may take before another request may collect it instead (its reader is slow). */
    private static final long COLLECT_NANOS = 120_000_000_000L;

    private final long maxBytes;
    private final LongSupplier nanos;
    private final LinkedHashMap<UUID, byte[]> kept = new LinkedHashMap<>(64, 0.75f, true);
    private long keptBytes;
    /** The pictures being read into memory, one request at a time each. Read and changed holding it. */
    private final Map<UUID, Collected> collecting = new HashMap<>();

    /** A picture being read into memory since {@code began}. */
    private static final class Collected {
        private final int size;
        private final long began;
        /** What is read so far, {@code filled} bytes; null once it is kept or given up. */
        private byte @Nullable [] bytes;
        private int filled;

        private Collected(int size, long began) {
            this.size = size;
            this.began = began;
            this.bytes = new byte[size];
        }
    }

    @Autowired
    WholePictures(@Value("${rrpg.pictures.cache:64MB}") DataSize max) {
        this(max.toBytes(), System::nanoTime);
    }

    WholePictures(long maxBytes, LongSupplier nanos) {
        this.maxBytes = maxBytes;
        this.nanos = nanos;
    }

    /** How many bytes the picture is when it is kept; null when it is not. */
    @Nullable Integer sizeOf(UUID imageId) {
        synchronized (kept) {
            byte[] whole = kept.get(imageId);
            return whole == null ? null : whole.length;
        }
    }

    /**
     * A copy of at most {@code length} of the picture's bytes, those after the first {@code from}; null when it is not
     * kept. An answer takes a piece at a time, as it may be read for long: one that held the picture would keep it in
     * memory after it was let go here.
     */
    byte @Nullable [] piece(UUID imageId, int from, int length) {
        byte[] whole;
        synchronized (kept) {
            whole = kept.get(imageId);
        }
        return whole == null ? null : Arrays.copyOfRange(whole, from, Math.min(from + length, whole.length));
    }

    /**
     * What reads a picture of {@code size} bytes piece by piece, so that the picture is kept once all of it has been
     * read in order: {@code pieces} itself when the picture is too large to keep, another request is reading it, or too
     * much is being read already. When its reader closes it before that, or a piece cannot be read, what was read is
     * let go of at once.
     */
    PictureStream.Pieces keeping(UUID imageId, int size, PictureStream.Pieces pieces) {
        if (size <= 0 || size > maxBytes / 4) {
            return pieces;
        }
        Collected mine = collect(imageId, size);
        if (mine == null) {
            return pieces;
        }
        return new PictureStream.Pieces() {
            @Override
            public byte @Nullable [] read(int from, int length) {
                byte[] piece;
                try {
                    piece = pieces.read(from, length);
                } catch (RuntimeException e) {
                    giveUp(imageId, mine);
                    throw e;
                }
                byte[] whole = add(imageId, mine, from, piece);
                if (whole != null) {
                    keep(imageId, whole);
                }
                return piece;
            }

            @Override
            public void close() {
                giveUp(imageId, mine);
                pieces.close();
            }
        };
    }

    /** Lets go of what was collected, unless it is kept, or given up, already. */
    private void giveUp(UUID imageId, Collected mine) {
        synchronized (collecting) {
            mine.bytes = null;
            collecting.remove(imageId, mine);
        }
    }

    /** Begins to collect a picture; null when that is not to be. Those that have been read for long are given up. */
    private @Nullable Collected collect(UUID imageId, int size) {
        long now = nanos.getAsLong();
        synchronized (collecting) {
            collecting.values().removeIf(other -> {
                if (now - other.began < COLLECT_NANOS) {
                    return false;
                }
                other.bytes = null; // its reader may go on for long
                return true;
            });
            long taken = collecting.values().stream().mapToLong(other -> other.size).sum();
            if (collecting.containsKey(imageId) || taken + size > maxBytes / 2) {
                return null;
            }
            Collected mine = new Collected(size, now);
            collecting.put(imageId, mine);
            return mine;
        }
    }

    /** Adds the piece read after the first {@code from} bytes; gives the picture when that was the last one. */
    private byte @Nullable [] add(UUID imageId, Collected mine, int from, byte @Nullable [] piece) {
        synchronized (collecting) {
            byte[] bytes = mine.bytes;
            if (bytes == null) {
                return null;
            }
            // Gone, or not the next piece: not a whole picture
            boolean next = piece != null && piece.length > 0 && from == mine.filled && piece.length <= mine.size - from;
            if (next) {
                System.arraycopy(piece, 0, bytes, from, piece.length);
                mine.filled += piece.length;
                if (mine.filled < mine.size) {
                    return null;
                }
            }
            mine.bytes = null;
            collecting.remove(imageId, mine);
            return next ? bytes : null;
        }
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
