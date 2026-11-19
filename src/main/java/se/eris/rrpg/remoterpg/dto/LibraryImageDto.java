package se.eris.rrpg.remoterpg.dto;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** A picture in the image library, without its bytes: its name, size in pixels (if known) and labels. */
public record LibraryImageDto(UUID id, String name, String contentType, Integer width, Integer height,
                              List<Label> labels, Instant createdAt) {

    /** One of the image's labels. */
    public record Label(UUID id, String name) {
    }
}
