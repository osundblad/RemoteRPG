package se.eris.rrpg.remoterpg.fog;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.nio.ByteBuffer;
import java.util.BitSet;
import java.util.Collection;
import java.util.HashMap;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;

/**
 * Which parts of which walls the PCs have looked at. Each wall is cut into pieces of {@link #PIECE} board pixels
 * (half a square, the step walls snap to), and a piece counts as seen once any of it has been in view. A wall that
 * bends is cut up line by line, the pieces counted on from one line to the next, so that no piece goes round a bend:
 * seeing a wall up to a bend tells nothing of where it goes from there.
 *
 * <p>Stored as, for each wall: its 16-byte id, a 2-byte length, and that many bytes of piece bits
 * ({@link BitSet#toByteArray()}). The walls are written in the order of their ids, so the same pieces are always the
 * same bytes (and a fog that has not changed is not written or sent again); they are read in any order.
 */
public final class SeenWalls {

    public static final double PIECE = 35;

    /**
     * How far (in pieces) what was seen must reach into a piece for it to count: walls often meet right where two pieces
     * do, and rounding must not mark the one behind the other wall.
     */
    private static final double ROUNDING = 1e-6;

    private final Map<UUID, BitSet> pieces;

    private SeenWalls(Map<UUID, BitSet> pieces) {
        this.pieces = pieces;
    }

    public static @NonNull SeenWalls none() {
        return new SeenWalls(new HashMap<>());
    }

    /** Marks the part of the wall from {@code from} to {@code to} (0 at its first end, 1 at its second) as seen. */
    public void mark(UUID wall, double length, double from, double to) {
        mark(wall, 0, length, from, to);
    }

    /**
     * As {@link #mark(UUID, double, double, double)}, of one straight line of the wall, {@code length} long, whose
     * pieces start at number {@code firstPiece} of the wall's.
     */
    public void mark(UUID wall, int firstPiece, double length, double from, double to) {
        int count = count(length);
        int first = Math.clamp((int) Math.floor(from * length / PIECE + ROUNDING), 0, count - 1);
        int last = Math.clamp((int) Math.ceil(to * length / PIECE - ROUNDING) - 1, first, count - 1);
        pieces.computeIfAbsent(wall, id -> new BitSet()).set(firstPiece + first, firstPiece + last + 1);
    }

    /**
     * The seen part of the wall as {from, to} along it, running from the start of the first seen piece to the end
     * of the last; null when none of it has been seen.
     */
    public double @Nullable [] extent(UUID wall, double length) {
        BitSet bits = pieces.get(wall);
        if (bits == null || bits.isEmpty()) {
            return null;
        }
        int count = count(length);
        int first = Math.min(bits.nextSetBit(0), count - 1);
        int last = Math.min(bits.length() - 1, count - 1);
        return length == 0 ? new double[]{0, 1}
                : new double[]{first * PIECE / length, Math.min(1, (last + 1) * PIECE / length)};
    }

    /**
     * As {@link #extent(UUID, double)}, of one straight line of the wall, {@code length} long, whose pieces start at
     * number {@code firstPiece} of the wall's.
     */
    public double @Nullable [] extent(UUID wall, int firstPiece, double length) {
        BitSet bits = pieces.get(wall);
        if (bits == null) {
            return null;
        }
        int end = firstPiece + count(length);
        int first = bits.nextSetBit(firstPiece);
        if (first < 0 || first >= end) {
            return null;
        }
        int last = bits.previousSetBit(end - 1);
        return length == 0 ? new double[]{0, 1} : new double[]{(first - firstPiece) * PIECE / length,
                Math.min(1, (last - firstPiece + 1) * PIECE / length)};
    }

    /** Whether the piece of the wall at {@code at} along it (0 at its first end, 1 at its second) has been seen. */
    public boolean seenAt(UUID wall, double length, double at) {
        BitSet bits = pieces.get(wall);
        return bits != null && bits.get(Math.clamp((int) Math.floor(at * length / PIECE), 0, count(length) - 1));
    }

    /**
     * Forgets what was seen of these walls, which have moved: their pieces were seen where they lay, not where they
     * lie now. Whether any of them had been seen.
     */
    public boolean forget(Collection<UUID> walls) {
        boolean any = false;
        for (UUID wall : walls) {
            any |= pieces.remove(wall) != null;
        }
        return any;
    }

    /** Forgets walls that no longer exist. */
    public void retain(Set<UUID> walls) {
        pieces.keySet().retainAll(walls);
    }

    /** The same pieces under new wall ids; walls missing from {@code ids} are forgotten. */
    public @NonNull SeenWalls renamed(Map<UUID, UUID> ids) {
        Map<UUID, BitSet> renamed = new HashMap<>();
        pieces.forEach((wall, bits) -> {
            UUID id = ids.get(wall);
            if (id != null) {
                renamed.put(id, bits);
            }
        });
        return new SeenWalls(renamed);
    }

    /** How many pieces a straight line {@code length} long is cut into. */
    static int count(double length) {
        return Math.max(1, (int) Math.ceil(length / PIECE));
    }

    public byte[] toBytes() {
        int size = 0;
        Map<UUID, byte[]> encoded = new TreeMap<>();
        for (Map.Entry<UUID, BitSet> entry : pieces.entrySet()) {
            byte[] bits = entry.getValue().toByteArray();
            encoded.put(entry.getKey(), bits);
            size += 16 + 2 + bits.length;
        }
        ByteBuffer buffer = ByteBuffer.allocate(size);
        for (Map.Entry<UUID, byte[]> entry : encoded.entrySet()) {
            buffer.putLong(entry.getKey().getMostSignificantBits()).putLong(entry.getKey().getLeastSignificantBits());
            buffer.putShort((short) entry.getValue().length).put(entry.getValue());
        }
        return buffer.array();
    }

    public static @NonNull SeenWalls fromBytes(byte[] data) {
        Map<UUID, BitSet> pieces = new HashMap<>();
        ByteBuffer buffer = ByteBuffer.wrap(data);
        while (buffer.remaining() >= 18) {
            UUID id = new UUID(buffer.getLong(), buffer.getLong());
            int length = Short.toUnsignedInt(buffer.getShort());
            if (length > buffer.remaining()) {
                break;
            }
            byte[] bits = new byte[length];
            buffer.get(bits);
            pieces.put(id, BitSet.valueOf(bits));
        }
        return new SeenWalls(pieces);
    }
}
