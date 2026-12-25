package se.eris.rrpg.remoterpg.service;

import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * About how many bytes the things kept in memory take, by id, and which of them were used longest ago: those to be let
 * go of once all take more than a limit. The caller keeps the things themselves: it tells of a use once the thing is
 * kept, and calls {@link #forget} before it lets go of one, so that nothing is kept uncounted.
 */
final class KeptSizes {

    private final long max;
    /** The one used longest ago first. */
    private final Map<UUID, Long> sizes = new LinkedHashMap<>(16, 0.75f, true);
    private long all;

    KeptSizes(long max) {
        this.max = max;
    }

    /** The thing is used, and takes this much now. Gives those to let go of, which may be all others, but never it. */
    synchronized List<UUID> used(UUID id, long bytes) {
        Long before = sizes.put(id, bytes);
        all += bytes - (before == null ? 0 : before);
        List<UUID> tooMuch = new ArrayList<>();
        Iterator<Map.Entry<UUID, Long>> oldest = sizes.entrySet().iterator();
        while (all > max && sizes.size() > 1) {
            Map.Entry<UUID, Long> entry = oldest.next();
            tooMuch.add(entry.getKey());
            all -= entry.getValue();
            oldest.remove();
        }
        return tooMuch;
    }

    /** The thing is let go of. */
    synchronized void forget(UUID id) {
        Long bytes = sizes.remove(id);
        all -= bytes == null ? 0 : bytes;
    }

    /** About how many bytes all take, for tests. */
    synchronized long all() {
        return all;
    }
}
