package se.eris.rrpg.remoterpg.web;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.service.PicturePieces;
import se.eris.rrpg.remoterpg.service.Thumbnails;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.time.Duration;
import java.util.UUID;
import java.util.function.Supplier;

/**
 * Serves a stored image, or a small copy of it when a size is asked for. Stored images never change. An image served
 * as it is is sent a piece at a time ({@link PictureStream}), also when a small copy was asked for and there is none.
 */
@Component
public class ImageResponses {

    private final Thumbnails thumbnails;
    private final PicturePieces pieces;

    public ImageResponses(Thumbnails thumbnails, PicturePieces pieces) {
        this.thumbnails = thumbnails;
        this.pieces = pieces;
    }

    /**
     * Serves a campaign's image the caller has been checked for, or a small copy of it. {@code original} loads it
     * whole, which is done only when a small copy has to be made.
     */
    @NonNull ResponseEntity<InputStreamResource> ofCampaign(UUID sessionId, UUID imageId, String contentType,
                                                            Supplier<byte[]> original, @Nullable Integer size) {
        return of(imageId, contentType, original, () -> pieces.ofCampaign(sessionId, imageId), size);
    }

    /** As {@link #ofCampaign}, a library image, in the library or in the trash. */
    @NonNull ResponseEntity<InputStreamResource> ofLibrary(UUID imageId, String contentType, Supplier<byte[]> original,
                                                           @Nullable Integer size) {
        return of(imageId, contentType, original, () -> pieces.ofLibrary(imageId), size);
    }

    private ResponseEntity<InputStreamResource> of(UUID id, String contentType, Supplier<byte[]> original,
                                                   Supplier<PicturePieces.Stored> stored, @Nullable Integer size) {
        if (size != null && size > 0) {
            Thumbnails.Thumbnail copy = thumbnails.of(id, original, size);
            if (copy != null) {
                return answer(copy.contentType(), copy.data().length, new ByteArrayInputStream(copy.data()));
            }
        }
        PicturePieces.Stored picture = stored.get();
        PictureStream stream = new PictureStream(picture.size(),
                (from, length) -> pieces.piece(picture, from, length));
        return answer(contentType, stream.size(), stream);
    }

    /** An {@link InputStreamResource}, the one kind of resource Spring always sends whole, whatever range is asked. */
    private static ResponseEntity<InputStreamResource> answer(String contentType, long length, InputStream body) {
        ResponseEntity.BodyBuilder answer = ResponseEntity.ok();
        if (length > PictureStream.PIECE) {
            // A picture of several pieces may break off. The connection then has to end for the client to notice at
            // once, and it ends after the answer only when the answer says so.
            answer.header(HttpHeaders.CONNECTION, "close");
        }
        return answer
                .contentType(MediaType.parseMediaType(contentType))
                .contentLength(length)
                .cacheControl(CacheControl.maxAge(Duration.ofDays(1)).cachePrivate().immutable())
                .body(new InputStreamResource(body));
    }
}
