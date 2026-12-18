package se.eris.rrpg.remoterpg.store;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.lang.invoke.MethodHandle;
import java.lang.invoke.MethodHandles;
import java.lang.reflect.RecordComponent;
import java.util.Arrays;
import java.util.List;

/**
 * Refuses a change to the play state that brings the character NUL (U+0000) in a text: Postgres refuses it in text
 * columns, so such a row could never be written, and the campaign's later changes would wait for ever; refused when it
 * is made, its change goes no further. The play state's JSON is kept in text columns too, which keep the JSON escape of
 * NUL (a backslash, {@code u} and four zeros) as any other text. No stored row holds a NUL, so any is the change's, and
 * what is stored already never stops a change to the rest of its row. Text coming in is refused before (see
 * {@code config.TextWithoutNulConfiguration}); this holds for every way in.
 */
public final class TextWithoutNul {

    /** What a refusal says. */
    public static final String REFUSED = "Text may not hold the character NUL";

    /** The text components of each kind of row, read once. */
    private static final ClassValue<List<MethodHandle>> TEXTS = new ClassValue<>() {
        @Override
        protected @NonNull List<MethodHandle> computeValue(Class<?> type) {
            return Arrays.stream(type.getRecordComponents())
                    .filter(component -> component.getType() == String.class)
                    .map(TextWithoutNul::accessor)
                    .toList();
        }
    };

    private TextWithoutNul() {
    }

    /** Refuses, as a bad request, a thing whose row or a row of its children has a NUL in a text. */
    static void check(Stored stored) {
        check(stored.row());
        stored.children().forEach(rows -> rows.forEach(TextWithoutNul::check));
    }

    private static void check(Record row) {
        for (MethodHandle text : TEXTS.get(row.getClass())) {
            if (holdsNul(read(text, row))) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, REFUSED);
            }
        }
    }

    /** Whether the text holds a NUL, which the database cannot hold. */
    public static boolean holdsNul(@Nullable String text) {
        return text != null && text.indexOf('\0') >= 0;
    }

    private static MethodHandle accessor(RecordComponent component) {
        try {
            return MethodHandles.publicLookup().unreflect(component.getAccessor());
        } catch (IllegalAccessException e) {
            throw new IllegalStateException("Cannot read " + component, e);
        }
    }

    private static String read(MethodHandle text, Record row) {
        try {
            return (String) text.invoke(row);
        } catch (RuntimeException | Error e) {
            throw e;
        } catch (Throwable e) {
            throw new IllegalStateException(e);
        }
    }
}
