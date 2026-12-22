package se.eris.rrpg.remoterpg.store;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.lang.invoke.MethodHandle;
import java.lang.invoke.MethodHandles;
import java.lang.reflect.RecordComponent;
import java.util.Arrays;
import java.util.List;
import java.util.function.Consumer;

/**
 * The components of one type (the times, the texts) of the records of rows, read through method handles found once per
 * kind of row: the checks that run on every change of the play state ({@link StorableTimes}, {@link TextWithoutNul})
 * read their values through these.
 *
 * @param <T> the type of the components
 */
final class RecordComponents<T> {

    private final Class<T> type;
    /** The accessors of the components of {@link #type} of each kind of row, read once. */
    private final ClassValue<List<MethodHandle>> accessors = new ClassValue<>() {
        @Override
        protected @NonNull List<MethodHandle> computeValue(Class<?> rowType) {
            return Arrays.stream(rowType.getRecordComponents())
                    .filter(component -> component.getType() == type)
                    .map(RecordComponents::accessor)
                    .toList();
        }
    };

    private RecordComponents(Class<T> type) {
        this.type = type;
    }

    /** The components of exactly this type (not of a subtype). */
    static <T> @NonNull RecordComponents<T> ofType(Class<T> type) {
        return new RecordComponents<>(type);
    }

    /** Gives each value of the row's components of this type that is not null to {@code action}, in order. */
    void forEachValue(Record row, Consumer<? super T> action) {
        for (MethodHandle accessor : accessors.get(row.getClass())) {
            @Nullable T value = read(accessor, row);
            if (value != null) {
                action.accept(value);
            }
        }
    }

    private static MethodHandle accessor(RecordComponent component) {
        try {
            return MethodHandles.publicLookup().unreflect(component.getAccessor());
        } catch (IllegalAccessException e) {
            throw new IllegalStateException("Cannot read " + component, e);
        }
    }

    private @Nullable T read(MethodHandle accessor, Record row) {
        try {
            return type.cast(accessor.invoke(row));
        } catch (RuntimeException | Error e) {
            throw e;
        } catch (Throwable e) {
            throw new IllegalStateException(e);
        }
    }
}
