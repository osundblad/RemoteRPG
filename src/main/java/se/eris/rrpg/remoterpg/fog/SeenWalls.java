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
 * (half a square, the step walls snap to), and a piece counts as seen once any of it has been in view.
 *
 * <p>Stored as, for each wall: its 16-byte id, a 2-byte length, and that many bytes of piece bits
 * ({@link BitSet#toByteArray()}). The walls are written in the order of their ids, so the same pieces are always the
 * same bytes (and a fog that has not changed is not written or sent again); they are read in any order.
 */
public final class SeenWalls {

    public static final double PIECE = 35;
    /** How little of a piece (as a share of it) is none of it: what is left of working out where a part ends. */
    private static final double AT_ITS_END = 1e-9;

    private final Map<UUID, BitSet> pieces;

    private SeenWalls(Map<UUID, BitSet> pieces) {
        this.pieces = pieces;
    }

    public static @NonNull SeenWalls none() {
        return new SeenWalls(new HashMap<>());
    }

    /**
     * Marks the part of the wall from {@code from} to {@code to} (0 at its first end, 1 at its second) as seen. A part
     * that ends where a piece begins, as most do on a grid, leaves that piece unseen however its last bits fell.
     */
    public void mark(UUID wall, double length, double from, double to) {
        int count = count(length);
        int first = Math.clamp((int) Math.floor(from * length / PIECE + AT_ITS_END), 0, count - 1);
        int last = Math.clamp((int) Math.ceil(to * length / PIECE - AT_ITS_END) - 1, first, count - 1);
        pieces.computeIfAbsent(wall, id -> new BitSet()).set(first, last + 1);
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

    private static int count(double length) {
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
