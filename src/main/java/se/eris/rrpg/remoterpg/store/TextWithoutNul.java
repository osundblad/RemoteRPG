package se.eris.rrpg.remoterpg.store;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.lang.invoke.MethodHandle;
import java.lang.invoke.MethodHandles;
import java.lang.reflect.RecordComponent;
import java.util.Arrays;
import java.util.List;

/**
 * Refuses a change to the play state that brings text the database cannot hold: the character NUL (U+0000), which
 * Postgres refuses in text, or, in text that is JSON (an object or a list, as the JSON columns hold), its escape (a
 * backslash, {@code u} and four zeros), which it refuses in JSONB. Such a row could never be written, so the
 * campaign's later changes would wait for ever; refused when it is made, its change goes no further. NUL itself is
 * never stored, so any is new; of the escapes only what the change brings counts: a text with no more of them than
 * the row had before passes, so that what is stored already never stops a change to the rest of its row. Text coming
 * in is refused before (see {@code config.TextWithoutNulConfiguration}); this holds for every way in.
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

    /**
     * Refuses, as a bad request, a thing whose row or a row of its children has a NUL in a text, or more of its JSON
     * escapes than it had before (see {@link #escapes}): {@code before} is the thing as it is stored, null for a new
     * one; a child row not stored before counts as new.
     */
    static void check(Stored now, Stored before) {
        check(now.row(), before == null ? null : before.row());
        for (int i = 0; i < now.children().size(); i++) {
            List<? extends Record> were = before == null || i >= before.children().size()
                    ? List.of() : before.children().get(i);
            for (Record child : now.children().get(i)) {
                if (!were.contains(child)) {
                    check(child, null);
                }
            }
        }
    }

    /**
     * Refuses a row with a NUL in a text, or more JSON escapes of it than {@code before} (of the same kind, or null)
     * has in that text.
     */
    private static void check(Record row, Record before) {
        for (MethodHandle text : TEXTS.get(row.getClass())) {
            String value = read(text, row);
            if (value == null) {
                continue;
            }
            int escapes = escapes(value);
            if (value.indexOf('\0') >= 0
                    || escapes > 0 && escapes > (before == null ? 0 : escapes(read(text, before)))) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, REFUSED);
            }
        }
    }

    /** Whether the text holds what the database cannot hold: a NUL, or a JSON escape of one (see {@link #escapes}). */
    public static boolean holdsNul(String text) {
        return text != null && (text.indexOf('\0') >= 0 || escapes(text) > 0);
    }

    /**
     * How many JSON escapes of NUL the text holds, in text that is JSON (it starts with an object or a list): a
     * backslash, {@code u} and four zeros after an even number of backslashes (none, or escaped ones), which reads as
     * NUL in JSON. Other text that shows the escape (a label typed so) holds none: a text column keeps it.
     */
    static int escapes(String text) {
        if (text == null) {
            return 0;
        }
        String start = text.stripLeading();
        if (!start.startsWith("{") && !start.startsWith("[")) {
            return 0;
        }
        int nuls = 0;
        for (int at = text.indexOf("\\u0000"); at >= 0; at = text.indexOf("\\u0000", at + 1)) {
            int backslashes = 0;
            for (int i = at; i >= 0 && text.charAt(i) == '\\'; i--) {
                backslashes++;
            }
            if (backslashes % 2 == 1) {
                nuls++;
            }
        }
        return nuls;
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
