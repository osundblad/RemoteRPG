package se.eris.rrpg.remoterpg.generator.engine.table.lookup;

import java.util.Collection;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;

public class LookupTable<V> {

    private final Map<IntRange, Entry<V>> entries = new HashMap<>();
    private Entry<V> unmatched;

    public LookupTable<V> addAll(Collection<Entry<V>> entries) {
        // validate that none of the added entries overlap
        LookupTable<V> validationTable = new LookupTable<>();
        entries.forEach(validationTable::add);
        // validate that none of the added entries overlap the existing entries
        entries.forEach(this::validateNoOverlap);
        // add the entries
        entries.forEach(this::addInternal);
        return this;
    }

    public LookupTable<V> add(Entry<V> entry) {
        validateNoOverlap(entry);
        addInternal(entry);
        return this;
    }

    private void addInternal(Entry<V> entry) {
        if (entry.range.equals(IntRange.UNMATCHED)) {
            this.unmatched = entry;
            return;
        }
        this.entries.put(entry.range, entry);
    }

    private void validateNoOverlap(Entry<V> entry) {
        if (entry.range.equals(IntRange.UNMATCHED)) {
            if (this.unmatched != null) {
                throw new IllegalArgumentException("Unmatched entry already set to %s".formatted(this.unmatched));
            }
            this.unmatched = entry;
            return;
        }
        Optional<IntRange> overlap = this.entries.keySet().stream()
                .filter(range -> range.overlap(entry.range()))
                .findFirst();
        if (overlap.isPresent()) {
            throw new IllegalArgumentException("Entry %s overlaps with existing entry %s".formatted(entry, overlap.get()));
        }
    }

    public V get(int value) {
        return entries.values().stream()
                .filter(entry -> entry.range.contains(value))
                .findFirst()
                .map(Entry::value)
                .orElseGet(() -> {
                    if (unmatched != null) {
                        return unmatched.value();
                    }
                    throw new IllegalArgumentException("No entry found for value: " + value);
                });
    }

    public record Entry<V>(IntRange range, V value) {
    }
}
