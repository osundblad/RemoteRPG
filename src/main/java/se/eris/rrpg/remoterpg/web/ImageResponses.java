package se.eris.rrpg.remoterpg.web;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import se.eris.rrpg.remoterpg.service.Thumbnails;

import java.time.Duration;
import java.util.UUID;
import java.util.function.Supplier;

/** Serves a stored image, or a small copy of it when a size is asked for. Stored images never change. */
final class ImageResponses {

    private ImageResponses() {
    }

    /**
     * Serves a picture known by its id (a campaign's image or a library image), or a small copy of it, loading the
     * picture with {@code original} only when it is needed: a small copy that is cached is served without it.
     */
    static @NonNull ResponseEntity<byte[]> of(UUID id, String contentType, Supplier<byte[]> original,
                                              @Nullable Integer size, Thumbnails thumbnails) {
        byte[] data;
        if (size != null && size > 0) {
            Thumbnails.Thumbnail thumbnail = thumbnails.of(id, contentType, original, size);
            contentType = thumbnail.contentType();
            data = thumbnail.data();
        } else {
            data = original.get();
        }
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(contentType))
                .cacheControl(CacheControl.maxAge(Duration.ofDays(1)).cachePrivate().immutable())
                .body(data);
    }
}
