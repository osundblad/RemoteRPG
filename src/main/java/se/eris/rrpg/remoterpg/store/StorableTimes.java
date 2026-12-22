package se.eris.rrpg.remoterpg.store;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.lang.invoke.MethodHandle;
import java.lang.invoke.MethodHandles;
import java.lang.reflect.RecordComponent;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Refuses a change to the play state that brings a time outside the years 1 to 9999: Postgres refuses times far
 * enough out, so such a row could never be written, and the campaign's later changes would wait for ever; refused when
 * it is made, its change goes no further, as one with a NUL in a text ({@link TextWithoutNul}). Times coming in (a
 * recap's session, the times in an import) read as any time Java can hold; this holds for every way in.
 */
public final class StorableTimes {

    /** What a refusal says. */
    public static final String REFUSED = "A time must be in the years 1 to 9999";

    /** The first time kept. */
    static final Instant FIRST = Instant.parse("0001-01-01T00:00:00Z");
    /** The first time past those kept. */
    static final Instant PAST_LAST = Instant.parse("+10000-01-01T00:00:00Z");

    /** The time components of each kind of row, read once. */
    private static final ClassValue<List<MethodHandle>> TIMES = new ClassValue<>() {
        @Override
        protected @NonNull List<MethodHandle> computeValue(Class<?> type) {
            return Arrays.stream(type.getRecordComponents())
                    .filter(component -> component.getType() == Instant.class)
                    .map(StorableTimes::accessor)
                    .toList();
        }
    };

    private StorableTimes() {
    }

    /**
     * Refuses, as a bad request, a thing whose row or a row of its children brings a time outside the years kept: one
     * it held already ({@code before}, as committed in memory, whether written yet or not) stays, as it was either
     * read from the database or passed this same check when it came.
     */
    static void check(Stored stored, @Nullable Stored before) {
        Set<Instant> held = new HashSet<>();
        if (before != null) {
            rows(before).forEach(row -> held.addAll(times(row)));
        }
        rows(stored).forEach(row -> times(row).forEach(time -> {
            if (!isStorable(time) && !held.contains(time)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, REFUSED);
            }
        }));
    }

    /** The thing's row and the rows of its children. */
    private static List<Record> rows(Stored stored) {
        List<Record> rows = new ArrayList<>();
        rows.add(stored.row());
        stored.children().forEach(rows::addAll);
        return rows;
    }

    private static List<Instant> times(Record row) {
        List<Instant> times = new ArrayList<>();
        for (MethodHandle time : TIMES.get(row.getClass())) {
            Instant value = read(time, row);
            if (value != null) {
                times.add(value);
            }
        }
        return times;
    }

    /** Whether the time is none, or in the years 1 to 9999. */
    public static boolean isStorable(@Nullable Instant time) {
        return time == null || !time.isBefore(FIRST) && time.isBefore(PAST_LAST);
    }

    private static MethodHandle accessor(RecordComponent component) {
        try {
            return MethodHandles.publicLookup().unreflect(component.getAccessor());
        } catch (IllegalAccessException e) {
            throw new IllegalStateException("Cannot read " + component, e);
        }
    }

    private static Instant read(MethodHandle time, Record row) {
        try {
            return (Instant) time.invoke(row);
        } catch (RuntimeException | Error e) {
            throw e;
        } catch (Throwable e) {
            throw new IllegalStateException(e);
        }
    }
}
