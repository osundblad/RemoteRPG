package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * A picture in the image library, without its bytes: its name, size in pixels (if known), labels, and when it went to
 * the trash (null while it is in the library).
 */
public record LibraryImageDto(UUID id, String name, String contentType, Integer width, Integer height,
                              List<Label> labels, Instant createdAt, @Nullable Instant trashedAt) {

    /** One of the image's labels. */
    public record Label(UUID id, String name) {
    }
}
