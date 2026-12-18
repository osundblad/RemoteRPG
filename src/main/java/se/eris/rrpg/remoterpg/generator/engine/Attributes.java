package se.eris.rrpg.remoterpg.generator.engine;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.UnaryOperator;
import java.util.stream.Stream;

/** Named lists of values collected along the tables a roll passes through. */
public record Attributes(Map<String, List<String>> attributes) {

    private static final Attributes EMPTY = new Attributes(Map.of());

    public Attributes {
        Map<String, List<String>> copy = new LinkedHashMap<>();
        attributes.forEach((key, value) -> copy.put(key, List.copyOf(value)));
        attributes = Collections.unmodifiableMap(copy);
    }

    public static @NonNull Attributes empty() {
        return EMPTY;
    }

    public static @NonNull Attributes from(String key, String... values) {
        return new Attributes(Map.of(key, List.of(values)));
    }

    public static @NonNull Attributes from(@Nullable Map<String, List<String>> attributes) {
        return attributes == null ? empty() : new Attributes(attributes);
    }

    /**
     * All of them merged in order, as merging them one after the other would (the keys in the order they first come,
     * each key's values in the order of the attributes they come from), copying each value once rather than at every
     * step: a result of thousands of rolls would otherwise copy what the earlier ones collected thousands of times.
     */
    public static @NonNull Attributes merged(List<Attributes> all) {
        Map<String, List<String>> merged = new LinkedHashMap<>();
        for (Attributes attributes : all) {
            attributes.attributes.forEach((key, values) ->
                    merged.computeIfAbsent(key, _ -> new ArrayList<>()).addAll(values));
        }
        return merged.isEmpty() ? EMPTY : new Attributes(merged);
    }

    public Attributes merge(Attributes other) {
        if (other.isEmpty()) {
            return this;
        }
        if (isEmpty()) {
            return other;
        }
        Map<String, List<String>> merged = new LinkedHashMap<>(attributes);
        other.attributes.forEach((key, value) -> merged.merge(key, value,
                (mine, theirs) -> Stream.concat(mine.stream(), theirs.stream()).toList()));
        return new Attributes(merged);
    }

    public boolean isEmpty() {
        return attributes.isEmpty();
    }

    public List<String> get(String attribute) {
        return attributes.getOrDefault(attribute, List.of());
    }

    /** Every value replaced by {@code mapper(value)}. */
    public @NonNull Attributes mapValues(UnaryOperator<String> mapper) {
        if (isEmpty()) {
            return this;
        }
        Map<String, List<String>> mapped = new LinkedHashMap<>();
        attributes.forEach((key, values) -> mapped.put(key, values.stream().map(mapper).toList()));
        return new Attributes(mapped);
    }
}
