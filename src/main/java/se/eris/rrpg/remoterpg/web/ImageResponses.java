package se.eris.rrpg.remoterpg.web;

import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import se.eris.rrpg.remoterpg.domain.StoredImage;
import se.eris.rrpg.remoterpg.service.Thumbnails;

import java.time.Duration;
import java.util.UUID;
import java.util.function.Supplier;

/** Serves a stored image, or a small copy of it when a size is asked for. Stored images never change. */
final class ImageResponses {

    private ImageResponses() {
    }

    static ResponseEntity<byte[]> of(StoredImage image, Integer size, Thumbnails thumbnails) {
        return of(image.getId(), image.getContentType(), image.getData(), size, thumbnails);
    }

    /** Serves a picture known by its id (a campaign's image or a library image), or a small copy of it. */
    static ResponseEntity<byte[]> of(UUID id, String contentType, byte[] data, Integer size, Thumbnails thumbnails) {
        return of(id, contentType, () -> data, size, thumbnails);
    }

    /**
     * As {@link #of(UUID, String, byte[], Integer, Thumbnails)}, loading the picture with {@code original} only when it
     * is needed: a small copy that is cached is served without it.
     */
    static ResponseEntity<byte[]> of(UUID id, String contentType, Supplier<byte[]> original, Integer size,
                                     Thumbnails thumbnails) {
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
