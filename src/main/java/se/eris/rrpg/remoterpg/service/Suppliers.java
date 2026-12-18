package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;

import java.util.function.Supplier;

/** Suppliers that work out what they give only when it is first asked for. */
final class Suppliers {

    private Suppliers() {
    }

    /**
     * What {@code supplier} gives, asked for only the first time and kept: for something that may never be needed and
     * is costly to work out, such as a sheet's derived values. A null is not kept, so it is asked for again. For one
     * thread: two asking at once may both ask {@code supplier}.
     */
    static <T> @NonNull Supplier<T> memoized(Supplier<T> supplier) {
        return new Supplier<>() {
            private T value;

            @Override
            public T get() {
                if (value == null) {
                    value = supplier.get();
                }
                return value;
            }
        };
    }
}
