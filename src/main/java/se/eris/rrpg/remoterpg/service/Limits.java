package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.util.unit.DataSize;

import java.util.Collections;
import java.util.EnumMap;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Every {@link Limit} as it is on this server: as the code has it, but for the sizes of uploads, which the server's
 * configuration sets.
 */
@Component
public class Limits {

    private final Map<Limit, Long> values = new EnumMap<>(Limit.class);

    public Limits(@Value(LibraryService.MAX_UPLOAD) DataSize libraryPicture,
                  @Value("${spring.servlet.multipart.max-file-size}") DataSize upload) {
        for (Limit limit : Limit.values()) {
            values.put(limit, limit.max());
        }
        values.put(Limit.LIBRARY_PICTURE_BYTES, libraryPicture.toBytes());
        values.put(Limit.UPLOAD_BYTES, upload.toBytes());
    }

    public long of(Limit limit) {
        return values.get(limit);
    }

    /** All of them by their keys, in the order they are listed. */
    public @NonNull Map<String, Long> byKey() {
        Map<String, Long> byKey = new LinkedHashMap<>();
        values.forEach((limit, value) -> byKey.put(limit.key(), value));
        return Collections.unmodifiableMap(byKey);
    }
}
