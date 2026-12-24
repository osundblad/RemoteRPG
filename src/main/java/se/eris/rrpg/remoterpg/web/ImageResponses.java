package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Component;
import org.springframework.util.unit.DataSize;
import se.eris.rrpg.remoterpg.service.PicturePieces;
import se.eris.rrpg.remoterpg.service.Thumbnails;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.LongSupplier;
import java.util.function.Supplier;

/**
 * Serves a stored image, or a small copy of it when a size is asked for. Stored images never change. An image served
 * as it is is sent a piece at a time ({@link PictureStream}), also when a small copy was asked for and there is none,
 * and either goes at least at a set pace ({@link PacedBody}): {@code rrpg.pictures.send-pace} (2 KB a second unless
 * set) once {@code rrpg.pictures.send-start} (30 s unless set) has gone, slower than a browser that loads a board's
 * pictures many at once over a poor line. A HEAD request is answered with the headers alone, without reading the
 * picture.
 *
 * <p>A campaign's picture never changes while it is there. So each has a tag, and a browser that says it keeps the
 * picture with that tag is answered that it has not changed, without any of it being read; and one sent whole
 * lately is sent from memory ({@link WholePictures}).
 */
@Component
public class ImageResponses {

    /** How long a browser keeps a picture without asking: a picture's bytes never change. */
    private static final CacheControl CACHED = CacheControl.maxAge(Duration.ofDays(1)).cachePrivate().immutable();
    /** Part of every tag: changed when small copies are made differently, so that browsers fetch them anew. */
    static final String TAG_VERSION = "1";

    private final Thumbnails thumbnails;
    private final PicturePieces pieces;
    private final WholePictures whole;
    /** The request being answered (Spring's stand-in for the current one). */
    private final HttpServletRequest request;
    private final long minPerSecond;
    private final Duration start;
    private final LongSupplier nanos;

    @Autowired
    public ImageResponses(Thumbnails thumbnails, PicturePieces pieces, HttpServletRequest request,
                          @Value("${rrpg.pictures.send-pace:2KB}") DataSize minPerSecond,
                          @Value("${rrpg.pictures.send-start:30s}") Duration start, WholePictures whole) {
        this(thumbnails, pieces, request, minPerSecond, start, System::nanoTime, whole);
    }

    ImageResponses(Thumbnails thumbnails, PicturePieces pieces, HttpServletRequest request, DataSize minPerSecond,
                   Duration start, LongSupplier nanos, WholePictures whole) {
        this.whole = whole;
        this.thumbnails = thumbnails;
        this.pieces = pieces;
        this.request = request;
        this.minPerSecond = minPerSecond.toBytes();
        this.start = start;
        this.nanos = nanos;
    }

    /**
     * Serves a campaign's image the caller has been checked for, or a small copy of it. {@code original} loads it
     * whole, which is done only when a small copy has to be made.
     */
    @NonNull ResponseEntity<InputStreamResource> ofCampaign(UUID sessionId, UUID imageId, String contentType,
                                                            Supplier<byte[]> original, @Nullable Integer size) {
        // A campaign's picture never changes while it is there: a browser that kept it is told so, without bytes.
        String tag = "\"" + TAG_VERSION + "-" + imageId + (small(size) ? "-" + size : "") + "\"";
        if (kept(tag)) {
            return ResponseEntity.status(HttpStatus.NOT_MODIFIED).eTag(tag).cacheControl(CACHED).build();
        }
        ResponseEntity<InputStreamResource> answer = ofCampaignsPicture(sessionId, imageId, contentType, original,
                size);
        return ResponseEntity.status(answer.getStatusCode()).headers(answer.getHeaders()).eTag(tag)
                .body(answer.getBody());
    }

    /** The picture or its small copy; the picture from memory when it was sent lately ({@link WholePictures}). */
    private ResponseEntity<InputStreamResource> ofCampaignsPicture(UUID sessionId, UUID imageId, String contentType,
                                                                   Supplier<byte[]> original,
                                                                   @Nullable Integer size) {
        if (small(size)) {
            Thumbnails.Thumbnail copy = thumbnails.of(imageId, original, size);
            if (copy != null) {
                return answer(copy.contentType(), copy.data().length, new ByteArrayInputStream(copy.data()));
            }
        }
        Integer kept = whole.sizeOf(imageId);
        if (kept != null) {
            return answer(contentType, kept, head() ? InputStream.nullInputStream()
                    : new PictureStream(kept, fromMemory(sessionId, imageId)));
        }
        PicturePieces.Stored picture = pieces.ofCampaign(sessionId, imageId);
        if (head()) {
            return answer(contentType, picture.size(), InputStream.nullInputStream());
        }
        PictureStream stream = new PictureStream(picture.size(), whole.keeping(imageId, picture.size(),
                (from, length) -> pieces.piece(picture, from, length)));
        return answer(contentType, stream.size(), stream);
    }

    /** Reads a picture kept in memory; from the database from when it is no longer kept. */
    private PictureStream.Pieces fromMemory(UUID sessionId, UUID imageId) {
        AtomicReference<PicturePieces.Stored> stored = new AtomicReference<>();
        return (from, length) -> {
            byte[] piece = whole.piece(imageId, from, length);
            if (piece != null) {
                return piece;
            }
            if (stored.get() == null) {
                stored.set(pieces.ofCampaign(sessionId, imageId));
            }
            return pieces.piece(stored.get(), from, length);
        };
    }

    /** Whether the browser says it keeps the picture with this tag (its {@code If-None-Match}). */
    private boolean kept(String tag) {
        String asked = request.getHeader(HttpHeaders.IF_NONE_MATCH);
        if (asked == null) {
            return false;
        }
        for (String one : asked.split(",")) {
            String given = one.strip();
            if (given.equals(tag) || given.equals("W/" + tag)) {
                return true;
            }
        }
        return false;
    }

    private static boolean small(@Nullable Integer size) {
        return size != null && size > 0;
    }

    /** As {@link #ofCampaign}, a library image, in the library or in the trash. */
    @NonNull ResponseEntity<InputStreamResource> ofLibrary(UUID imageId, String contentType, Supplier<byte[]> original,
                                                           @Nullable Integer size) {
        if (small(size)) {
            Thumbnails.Thumbnail copy = thumbnails.of(imageId, original, size);
            if (copy != null) {
                return answer(copy.contentType(), copy.data().length, new ByteArrayInputStream(copy.data()));
            }
        }
        PicturePieces.Stored picture = pieces.ofLibrary(imageId);
        if (head()) {
            return answer(contentType, picture.size(), InputStream.nullInputStream());
        }
        PictureStream stream = new PictureStream(picture.size(),
                (from, length) -> pieces.piece(picture, from, length));
        return answer(contentType, stream.size(), stream);
    }

    /** Whether the request asks for the headers alone, whose body the server would read only to throw it away. */
    private boolean head() {
        return HttpMethod.HEAD.matches(request.getMethod());
    }

    /** An {@link InputStreamResource}, the one kind of resource Spring always sends whole, whatever range is asked. */
    private ResponseEntity<InputStreamResource> answer(String contentType, long length, InputStream body) {
        ResponseEntity.BodyBuilder answer = ResponseEntity.ok();
        if (length > PictureStream.PIECE) {
            // A picture of several pieces may break off. The connection then has to end for the client to notice at
            // once, and it ends after the answer only when the answer says so.
            answer.header(HttpHeaders.CONNECTION, "close");
        }
        return answer
                .contentType(MediaType.parseMediaType(contentType))
                .contentLength(length)
                .cacheControl(CACHED)
                .body(new InputStreamResource(head() ? InputStream.nullInputStream()
                        : new PacedBody(body, minPerSecond, start, nanos)));
    }
}
