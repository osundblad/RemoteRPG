package se.eris.rrpg.remoterpg.web;

import org.apache.catalina.connector.ClientAbortException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.util.unit.DataSize;
import se.eris.rrpg.remoterpg.service.PicturePieces;
import se.eris.rrpg.remoterpg.service.Thumbnails;

import java.io.IOException;
import java.io.InputStream;
import java.time.Duration;
import java.util.Arrays;
import java.util.List;
import java.util.Objects;
import java.util.Random;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Supplier;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/** A stored picture is served as it is, or as a small copy when a size is asked for, cached by the browser a day. */
class ImageResponsesTests {

    private static final byte[] ORIGINAL = {1, 2, 3};
    private static final byte[] SMALL = {9};
    private static final String CACHED = "max-age=86400, private, immutable";

    private final UUID campaign = UUID.randomUUID();
    private final UUID id = UUID.randomUUID();
    private final Thumbnails thumbnails = mock(Thumbnails.class);
    private final PicturePieces pieces = mock(PicturePieces.class);
    private final MockHttpServletRequest request = new MockHttpServletRequest("GET", "/");
    private final AtomicLong now = new AtomicLong();
    private final WholePictures kept = new WholePictures(1024, now::get);
    private final ImageResponses responses = new ImageResponses(thumbnails, pieces, request, DataSize.ofKilobytes(2),
            Duration.ofSeconds(30), now::get, kept);
    @SuppressWarnings("unchecked")
    private final Supplier<byte[]> whole = mock(Supplier.class);

    @BeforeEach
    void aCampaignsPictureAndALibraryPicture() {
        PicturePieces.Stored ofCampaign = new PicturePieces.Stored(false, UUID.randomUUID(), ORIGINAL.length);
        PicturePieces.Stored ofLibrary = new PicturePieces.Stored(true, id, SMALL.length);
        when(pieces.ofCampaign(campaign, id)).thenReturn(ofCampaign);
        when(pieces.ofLibrary(id)).thenReturn(ofLibrary);
        when(pieces.piece(ofCampaign, 0, ORIGINAL.length)).thenReturn(ORIGINAL);
        when(pieces.piece(ofLibrary, 0, SMALL.length)).thenReturn(SMALL);
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(ints = {0, -1, -400})
    void withoutASizeTheOriginalIsServedInPieces_withItsType(Integer size) throws IOException {
        served(responses.ofCampaign(campaign, id, "image/png", whole, size), ORIGINAL, MediaType.IMAGE_PNG);
        served(responses.ofLibrary(id, "image/gif", whole, size), SMALL, MediaType.IMAGE_GIF);

        verifyNoInteractions(thumbnails, whole);
    }

    @ParameterizedTest
    @ValueSource(ints = {1, 64, 400})
    void aSizeServesTheSmallCopy_withItsType_withoutLoadingTheOriginal(int size) throws IOException {
        when(thumbnails.of(id, whole, size)).thenReturn(new Thumbnails.Thumbnail("image/jpeg", SMALL));

        served(responses.ofCampaign(campaign, id, "image/png", whole, size), SMALL, MediaType.IMAGE_JPEG);
        served(responses.ofLibrary(id, "image/png", whole, size), SMALL, MediaType.IMAGE_JPEG);

        verifyNoInteractions(whole);
    }

    /** As every WebP picture, which the server cannot make smaller. */
    @Test
    void aSizeOfAPictureWithoutASmallCopy_servesTheOriginalInPieces() throws IOException {
        when(thumbnails.of(any(), any(), anyInt())).thenReturn(null);

        served(responses.ofCampaign(campaign, id, "image/webp", whole, 100), ORIGINAL,
                MediaType.parseMediaType("image/webp"));

        verifyNoInteractions(whole);
    }

    /** One that is read in several pieces may break off, which the client sees by the connection's end. */
    @ParameterizedTest
    @CsvSource({"0, false", "1, true"})
    void onlyAPictureOfSeveralPiecesEndsItsConnection(int moreThanAPiece, boolean ends) {
        int size = PictureStream.PIECE + moreThanAPiece;
        PicturePieces.Stored large = new PicturePieces.Stored(false, UUID.randomUUID(), size);
        when(pieces.ofCampaign(campaign, id)).thenReturn(large);
        when(pieces.piece(large, 0, PictureStream.PIECE)).thenReturn(new byte[PictureStream.PIECE]);

        HttpHeaders headers = responses.ofCampaign(campaign, id, "image/png", whole, null).getHeaders();

        assertThat(headers.getConnection()).isEqualTo(ends ? List.of("close") : List.of());
    }

    /** The players of a campaign fetch the same pictures: the database is read for the first of them only. */
    @Test
    void aCampaignsPictureSentWholeIsServedFromMemoryTheNextTime_alsoItsHeadersAlone() throws IOException {
        served(responses.ofCampaign(campaign, id, "image/png", whole, null), ORIGINAL, MediaType.IMAGE_PNG);
        clearInvocations(pieces);

        served(responses.ofCampaign(campaign, id, "image/png", whole, null), ORIGINAL, MediaType.IMAGE_PNG);
        request.setMethod("HEAD");
        headersOnly(responses.ofCampaign(campaign, id, "image/png", whole, null), ORIGINAL.length,
                MediaType.IMAGE_PNG);

        verifyNoInteractions(pieces, whole);
    }

    /** An answer read slowly does not hold a picture that is let go. */
    @Test
    void aPictureLetGoWhileItIsSentFromMemoryGoesOnFromTheDatabase() throws IOException {
        int size = 2 * PictureStream.PIECE + 1;
        byte[] picture = new byte[size];
        new Random(1).nextBytes(picture);
        WholePictures small = new WholePictures(4L * size, now::get);
        ImageResponses answers = new ImageResponses(thumbnails, pieces, request, DataSize.ofKilobytes(2),
                Duration.ofSeconds(30), now::get, small);
        PicturePieces.Stored stored = new PicturePieces.Stored(false, UUID.randomUUID(), size);
        when(pieces.ofCampaign(campaign, id)).thenReturn(stored);
        when(pieces.piece(eq(stored), anyInt(), anyInt())).thenAnswer(call -> Arrays.copyOfRange(picture,
                call.getArgument(1), call.<Integer>getArgument(1) + call.<Integer>getArgument(2)));
        try (InputStream first = body(answers.ofCampaign(campaign, id, "image/png", whole, null))) {
            first.readAllBytes();
        }
        clearInvocations(pieces);

        try (InputStream body = body(answers.ofCampaign(campaign, id, "image/png", whole, null))) {
            byte[] start = body.readNBytes(10);
            verifyNoInteractions(pieces);
            for (int i = 0; i < 4; i++) {
                PictureStream.Pieces other = small.keeping(UUID.randomUUID(), size, (_, length) -> new byte[length]);
                other.read(0, size);
            }
            assertThat(small.sizeOf(id)).as("let go").isNull();

            byte[] rest = body.readAllBytes();

            assertThat(start).isEqualTo(Arrays.copyOf(picture, 10));
            assertThat(rest).isEqualTo(Arrays.copyOfRange(picture, 10, size));
            verify(pieces, never()).piece(stored, 0, PictureStream.PIECE);
            verify(pieces).piece(stored, PictureStream.PIECE, PictureStream.PIECE);
        }
    }

    private static InputStream body(ResponseEntity<InputStreamResource> response) throws IOException {
        return Objects.requireNonNull(response.getBody()).getInputStream();
    }

    /** A campaign's picture never changes while it is there, so a browser that kept it needs no bytes. */
    @Test
    void aCampaignsPictureHasATag_andABrowserThatKeepsItIsToldSoWithoutReadingThePicture() {
        when(thumbnails.of(id, whole, 64)).thenReturn(new Thumbnails.Thumbnail("image/jpeg", SMALL));
        String tag = responses.ofCampaign(campaign, id, "image/png", whole, null).getHeaders().getETag();
        String small = responses.ofCampaign(campaign, id, "image/png", whole, 64).getHeaders().getETag();
        assertThat(tag).isEqualTo("\"" + ImageResponses.TAG_VERSION + "-" + id + "\"");
        assertThat(small).isEqualTo("\"" + ImageResponses.TAG_VERSION + "-" + id + "-64\"");
        assertThat(responses.ofLibrary(id, "image/gif", whole, null).getHeaders().getETag()).isNull();
        clearInvocations(pieces, thumbnails);

        request.addHeader(HttpHeaders.IF_NONE_MATCH, "\"another\", W/" + tag);
        ResponseEntity<InputStreamResource> same = responses.ofCampaign(campaign, id, "image/png", whole, null);

        assertThat(same.getStatusCode()).isEqualTo(HttpStatus.NOT_MODIFIED);
        assertThat(same.getBody()).isNull();
        assertThat(same.getHeaders().getETag()).isEqualTo(tag);
        assertThat(same.getHeaders().getCacheControl()).isEqualTo(CACHED);
        verifyNoInteractions(pieces, thumbnails, whole);
        // The small copy is another picture, and a library picture is answered as before.
        assertThat(responses.ofCampaign(campaign, id, "image/png", whole, 64).getStatusCode())
                .isEqualTo(HttpStatus.OK);
        assertThat(responses.ofLibrary(id, "image/gif", whole, null).getStatusCode()).isEqualTo(HttpStatus.OK);
    }

    /** As Spring reads them: it would send the answer without its body, which nobody closed then. */
    @Test
    void theTagIsLookedForInEveryHeaderThatNamesSome() {
        String tag = responses.ofCampaign(campaign, id, "image/png", whole, null).getHeaders().getETag();
        clearInvocations(pieces);
        request.addHeader(HttpHeaders.IF_NONE_MATCH, "\"another\"");
        request.addHeader(HttpHeaders.IF_NONE_MATCH, tag);

        assertThat(responses.ofCampaign(campaign, id, "image/png", whole, null).getStatusCode())
                .isEqualTo(HttpStatus.NOT_MODIFIED);
        verifyNoInteractions(pieces);
    }

    /** The answer closed part-way, as when its client has gone: the next request collects the picture. */
    @Test
    void aPictureWhoseAnswerIsClosedPartWayIsCollectedByTheNext() throws IOException {
        int size = 2 * PictureStream.PIECE + 1;
        ImageResponses answers = new ImageResponses(thumbnails, pieces, request, DataSize.ofKilobytes(2),
                Duration.ofSeconds(30), now::get, new WholePictures(4L * size, now::get));
        PicturePieces.Stored stored = new PicturePieces.Stored(false, UUID.randomUUID(), size);
        when(pieces.ofCampaign(campaign, id)).thenReturn(stored);
        when(pieces.piece(eq(stored), anyInt(), anyInt())).thenAnswer(call -> new byte[call.<Integer>getArgument(2)]);
        try (InputStream left = body(answers.ofCampaign(campaign, id, "image/png", whole, null))) {
            assertThat(left.readNBytes(10)).hasSize(10);
        }

        try (InputStream next = body(answers.ofCampaign(campaign, id, "image/png", whole, null))) {
            assertThat(next.readAllBytes()).hasSize(size);
        }
        clearInvocations(pieces);
        try (InputStream fromMemory = body(answers.ofCampaign(campaign, id, "image/png", whole, null))) {
            assertThat(fromMemory.readAllBytes()).hasSize(size);
        }

        verifyNoInteractions(pieces);
    }

    /** A HEAD request is answered with what a GET would be, without its body, and without reading the picture. */
    @Test
    void theHeadersAloneAreServedWithoutReadingThePicture() throws IOException {
        request.setMethod("HEAD");
        when(thumbnails.of(id, whole, 64)).thenReturn(new Thumbnails.Thumbnail("image/jpeg", SMALL));

        headersOnly(responses.ofCampaign(campaign, id, "image/png", whole, null), ORIGINAL.length,
                MediaType.IMAGE_PNG);
        headersOnly(responses.ofLibrary(id, "image/gif", whole, null), SMALL.length, MediaType.IMAGE_GIF);
        headersOnly(responses.ofCampaign(campaign, id, "image/png", whole, 64), SMALL.length, MediaType.IMAGE_JPEG);

        verify(pieces, never()).piece(any(), anyInt(), anyInt());
    }

    /** A client that reads too slowly once the start has gone is cut off, a picture as its small copy. */
    @ParameterizedTest
    @NullSource
    @ValueSource(ints = 64)
    void aPictureReadTooSlowly_isCutOff(Integer size) throws IOException {
        when(thumbnails.of(id, whole, 64)).thenReturn(new Thumbnails.Thumbnail("image/jpeg", ORIGINAL));
        InputStream body = Objects.requireNonNull(responses.ofCampaign(campaign, id, "image/png", whole, size)
                .getBody()).getInputStream();

        assertThat(body.read()).isEqualTo(1);
        now.addAndGet(Duration.ofSeconds(29).toNanos());
        assertThat(body.read()).as("within the start").isEqualTo(2);
        now.addAndGet(Duration.ofSeconds(2).toNanos());

        assertThatThrownBy(body::read).isInstanceOf(ClientAbortException.class);
    }

    private static void headersOnly(ResponseEntity<InputStreamResource> response, int length, MediaType type)
            throws IOException {
        assertThat(response.getStatusCode().value()).isEqualTo(200);
        assertThat(response.getHeaders().getContentType()).isEqualTo(type);
        assertThat(response.getHeaders().getContentLength()).isEqualTo(length);
        assertThat(response.getBody()).isNotNull();
        assertThat(response.getBody().getInputStream().readAllBytes()).isEmpty();
    }

    private static void served(ResponseEntity<InputStreamResource> response, byte[] body, MediaType type)
            throws IOException {
        assertThat(response.getStatusCode().value()).isEqualTo(200);
        assertThat(response.getHeaders().getContentType()).isEqualTo(type);
        assertThat(response.getHeaders().getContentLength()).isEqualTo(body.length);
        assertThat(response.getHeaders().getFirst(HttpHeaders.CACHE_CONTROL)).isEqualTo(CACHED);
        assertThat(response.getBody()).isNotNull();
        assertThat(response.getBody().getInputStream().readAllBytes()).isEqualTo(body);
    }
}
