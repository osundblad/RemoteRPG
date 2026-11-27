package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentMatchers;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import se.eris.rrpg.remoterpg.service.Thumbnails;

import java.util.UUID;
import java.util.function.Supplier;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/** A stored picture is served as it is, or as a small copy when a size is asked for, cached by the browser a day. */
class ImageResponsesTests {

    private static final byte[] ORIGINAL = {1, 2, 3};
    private static final byte[] SMALL = {9};
    private static final String CACHED = "max-age=86400, private, immutable";

    private final UUID id = UUID.randomUUID();
    private final Thumbnails thumbnails = mock(Thumbnails.class);

    @ParameterizedTest
    @NullSource
    @ValueSource(ints = {0, -1, -400})
    void withoutASizeTheOriginalIsServed_withItsType(Integer size) {
        ResponseEntity<byte[]> response = ImageResponses.of(id, "image/png", () -> ORIGINAL, size, thumbnails);

        assertThat(response.getStatusCode().value()).isEqualTo(200);
        assertThat(response.getBody()).isEqualTo(ORIGINAL);
        assertThat(response.getHeaders().getContentType()).isEqualTo(MediaType.IMAGE_PNG);
        assertThat(response.getHeaders().getFirst(HttpHeaders.CACHE_CONTROL)).isEqualTo(CACHED);
        verifyNoInteractions(thumbnails);
    }

    @ParameterizedTest
    @ValueSource(ints = {1, 64, 400})
    void aSizeServesTheSmallCopy_withItsType_withoutLoadingTheOriginal(int size) {
        when(thumbnails.of(eq(id), eq("image/png"), ArgumentMatchers.<Supplier<byte[]>>any(), eq(size)))
                .thenReturn(new Thumbnails.Thumbnail("image/jpeg", SMALL));
        @SuppressWarnings("unchecked") Supplier<byte[]> original = mock(Supplier.class);

        ResponseEntity<byte[]> response = ImageResponses.of(id, "image/png", original, size, thumbnails);

        assertThat(response.getStatusCode().value()).isEqualTo(200);
        assertThat(response.getBody()).isEqualTo(SMALL);
        assertThat(response.getHeaders().getContentType()).isEqualTo(MediaType.IMAGE_JPEG);
        assertThat(response.getHeaders().getFirst(HttpHeaders.CACHE_CONTROL)).isEqualTo(CACHED);
        verifyNoInteractions(original);
    }

    @Test
    void theSmallCopyIsMadeFromTheOriginal_whenThumbnailsLoadIt() {
        when(thumbnails.of(any(UUID.class), anyString(), ArgumentMatchers.<Supplier<byte[]>>any(), anyInt()))
                .thenAnswer(call -> {
                    Supplier<byte[]> loaded = call.getArgument(2);
                    return new Thumbnails.Thumbnail("image/webp", loaded.get());
                });

        ResponseEntity<byte[]> response = ImageResponses.of(id, "image/png", () -> ORIGINAL, 100, thumbnails);

        assertThat(response.getBody()).isEqualTo(ORIGINAL);
        assertThat(response.getHeaders().getContentType()).isEqualTo(MediaType.parseMediaType("image/webp"));
    }
}
