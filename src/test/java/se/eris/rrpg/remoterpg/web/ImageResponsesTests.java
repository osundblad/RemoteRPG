package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import se.eris.rrpg.remoterpg.service.PicturePieces;
import se.eris.rrpg.remoterpg.service.Thumbnails;

import java.io.IOException;
import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.Mockito.mock;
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
    private final ImageResponses responses = new ImageResponses(thumbnails, pieces);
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
