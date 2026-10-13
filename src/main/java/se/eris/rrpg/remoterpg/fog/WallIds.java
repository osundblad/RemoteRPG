package se.eris.rrpg.remoterpg.fog;

import java.nio.ByteBuffer;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;

/** Stores a set of wall ids as 16-byte values one after another. */
public final class WallIds {

    private WallIds() {
    }

    public static byte[] toBytes(Set<UUID> ids) {
        ByteBuffer buffer = ByteBuffer.allocate(ids.size() * 16);
        for (UUID id : ids) {
            buffer.putLong(id.getMostSignificantBits()).putLong(id.getLeastSignificantBits());
        }
        return buffer.array();
    }

    public static Set<UUID> fromBytes(byte[] data) {
        Set<UUID> ids = new HashSet<>();
        ByteBuffer buffer = ByteBuffer.wrap(data);
        while (buffer.remaining() >= 16) {
            ids.add(new UUID(buffer.getLong(), buffer.getLong()));
        }
        return ids;
    }
}
