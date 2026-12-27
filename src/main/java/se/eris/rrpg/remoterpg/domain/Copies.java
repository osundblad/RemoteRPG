package se.eris.rrpg.remoterpg.domain;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import java.util.Objects;

/** Copies of what a client sends, for the records that hold it. */
final class Copies {

    private Copies() {
    }

    /**
     * The map as one that does not change, empty for none. Not one of {@link Map#copyOf}, which takes long for many
     * keys whose hashes are the same: whoever sends the map chooses its keys, and it is copied while it is read, before
     * anybody counts them.
     *
     * @throws NullPointerException when a key or a value is null, as {@link Map#copyOf}
     */
    static <K extends Comparable<K>, V> @NonNull Map<K, V> of(@Nullable Map<K, V> map) {
        if (map == null || map.isEmpty()) {
            return Map.of();
        }
        Map<K, V> copy = HashMap.newHashMap(map.size());
        map.forEach((key, value) -> copy.put(Objects.requireNonNull(key), Objects.requireNonNull(value)));
        return Collections.unmodifiableMap(copy);
    }
}
