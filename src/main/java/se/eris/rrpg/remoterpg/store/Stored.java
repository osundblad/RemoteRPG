package se.eris.rrpg.remoterpg.store;

import org.jspecify.annotations.NonNull;

import java.util.List;

/**
 * One thing as the store keeps it: its row, and the rows of its child tables in the order of {@link Kind#children()}
 * (a token's states, wounds and weapons). Immutable, so any thread may read it.
 */
public record Stored(Record row, List<List<? extends Record>> children) {

    public Stored {
        children = children.stream().<List<? extends Record>>map(List::copyOf).toList();
    }

    /** A thing without child rows. */
    public static @NonNull Stored of(Record row) {
        return new Stored(row, List.of());
    }

    /** The rows of the child table at {@code index} of {@link Kind#children()}. */
    @SuppressWarnings("unchecked")
    public <C extends Record> List<C> children(int index) {
        return (List<C>) children.get(index);
    }
}
