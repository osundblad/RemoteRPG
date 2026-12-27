package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.util.unit.DataSize;

import java.util.Collections;
import java.util.EnumMap;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Every {@link Limit} as it is on this server now, kept in memory, as it is asked on most changes: the default, or what
 * a superadmin set it to ({@link LimitSettings}, which keeps that in the database). The sizes of uploads are at most
 * what the server's configuration says.
 * <p>
 * The value in force is asked of what people make and write, on top of the most the code takes. What was there before a
 * limit was lowered stays: a text already longer may be kept or shortened, and a map with more on it takes changes but
 * nothing more.
 */
@Component
public class Limits {

    /** A limit's four values. */
    public record Values(@NonNull String key, long current, long byDefault, long min, long max) {
    }

    /** The limits the configuration sets: both the default and the most. */
    private final Map<Limit, Long> configured = new EnumMap<>(Limit.class);
    /** Those that are not the default, never changed but replaced. */
    private volatile Map<Limit, Long> changed = Map.of();

    public Limits(@Value(LibraryService.MAX_UPLOAD) DataSize libraryPicture,
                  @Value("${spring.servlet.multipart.max-file-size}") DataSize upload) {
        configured.put(Limit.LIBRARY_PICTURE_BYTES, libraryPicture.toBytes());
        configured.put(Limit.UPLOAD_BYTES, upload.toBytes());
    }

    /** The value in force. */
    public long of(Limit limit) {
        return changed.getOrDefault(limit, byDefault(limit));
    }

    /** Refuses a picture of more {@code bytes} than the limit in force: "A picture can be at most N MB". */
    void requirePictureSize(Limit limit, long bytes) {
        long most = of(limit);
        if (bytes > most) {
            throw Errors.overLimit("A picture can be at most " + DataSize.ofBytes(most).toMegabytes() + " MB");
        }
    }

    /** The four values of each, in the order they are listed. */
    public @NonNull Map<Limit, Values> all() {
        Map<Limit, Long> now = changed;
        Map<Limit, Values> all = new EnumMap<>(Limit.class);
        for (Limit limit : Limit.values()) {
            long byDefault = byDefault(limit);
            all.put(limit, new Values(limit.key(), now.getOrDefault(limit, byDefault), byDefault, min(limit),
                    max(limit)));
        }
        return Collections.unmodifiableMap(all);
    }

    /** The values in force by their keys, in the order they are listed. */
    public @NonNull Map<String, Long> byKey() {
        Map<String, Long> byKey = new LinkedHashMap<>();
        all().values().forEach(values -> byKey.put(values.key(), values.current()));
        return Collections.unmodifiableMap(byKey);
    }

    /**
     * Refuses a text longer than the limit in force: "{@code what} can be at most N characters". One no longer than
     * {@code before}, the text it takes the place of (null for none), passes: it was written when more was taken.
     */
    void requireLength(Limit limit, String what, String text, @Nullable String before) {
        requireLength(limit, what, text, before == null ? 0 : before.length());
    }

    /** As the one before, for a text that takes the place of one of {@code before} characters. */
    void requireLength(Limit limit, String what, String text, int before) {
        long most = of(limit);
        if (text.length() > most && text.length() > before) {
            throw Errors.overLimit(what + " can be at most " + most + " characters");
        }
    }

    /** Why {@code more} find no room beside the {@code present} under the limit in force; null when they do. */
    @Nullable String noRoom(Limit limit, long present, long more) {
        return limit.noRoom(present, more, of(limit));
    }

    /** Refuses {@code more} beside the {@code present} that find no room: see {@link #noRoom}. */
    void requireRoom(Limit limit, long present, long more) {
        requireRoom(noRoom(limit, present, more), null);
    }

    /**
     * Refuses for the reason {@code noRoom}, unless it is null, followed by what can be done about it ({@code advice},
     * null for nothing in particular).
     */
    static void requireRoom(@Nullable String noRoom, @Nullable String advice) {
        if (noRoom != null) {
            throw Errors.overLimit(advice == null ? noRoom : noRoom + ". " + advice);
        }
    }

    /** Puts these in force, the others being the default; each is kept within what it can be set to. */
    void change(Map<Limit, Long> values) {
        Map<Limit, Long> kept = new EnumMap<>(Limit.class);
        values.forEach((limit, value) -> kept.put(limit, Math.clamp(value, min(limit), max(limit))));
        changed = kept;
    }

    private long byDefault(Limit limit) {
        return configured.getOrDefault(limit, limit.byDefault());
    }

    private long min(Limit limit) {
        return Math.min(limit.min(), max(limit));
    }

    private long max(Limit limit) {
        return configured.getOrDefault(limit, limit.max());
    }
}
