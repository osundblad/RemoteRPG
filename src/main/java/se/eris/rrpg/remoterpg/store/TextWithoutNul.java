package se.eris.rrpg.remoterpg.store;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.lang.invoke.MethodHandle;
import java.lang.invoke.MethodHandles;
import java.lang.reflect.RecordComponent;
import java.util.Arrays;
import java.util.List;

/**
 * Refuses a row of the play state with text the database cannot hold: the character NUL (U+0000), which Postgres
 * refuses in text, or its escape in JSON (a backslash, {@code u} and four zeros), which it refuses in JSONB. Such a
 * row could never be written, so the campaign's later changes would wait for ever; refused when it is made, its
 * change goes no further. Text coming in is refused before (see {@code config.TextWithoutNulConfiguration}); this
 * holds for every way in.
 */
public final class TextWithoutNul {

    /** What a refusal says. */
    public static final String REFUSED = "Text may not hold the character NUL";

    /** The text components of each kind of row, read once. */
    private static final ClassValue<List<MethodHandle>> TEXTS = new ClassValue<>() {
        @Override
        protected List<MethodHandle> computeValue(Class<?> type) {
            return Arrays.stream(type.getRecordComponents())
                    .filter(component -> component.getType() == String.class)
                    .map(TextWithoutNul::accessor)
                    .toList();
        }
    };

    private TextWithoutNul() {
    }

    /** Refuses the thing's row or a row of its children that holds a NUL, as a bad request. */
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

    /**
     * Whether the text holds NUL, or its JSON escape (a backslash, {@code u} and four zeros) after an even number
     * of backslashes (none, or escaped ones), so that the text would read as NUL in JSON. Text that is not JSON but
     * shows the escape (a label typed so) is refused too, which costs nothing real.
     */
    public static boolean holdsNul(String text) {
        if (text == null) {
            return false;
        }
        if (text.indexOf('\0') >= 0) {
            return true;
        }
        for (int at = text.indexOf("\\u0000"); at >= 0; at = text.indexOf("\\u0000", at + 1)) {
            int backslashes = 0;
            for (int i = at; i >= 0 && text.charAt(i) == '\\'; i--) {
                backslashes++;
            }
            if (backslashes % 2 == 1) {
                return true;
            }
        }
        return false;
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
