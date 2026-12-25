package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Base64;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The size of a WebP picture is read from its header, for each kind of WebP: lossy (VP8), lossless (VP8L) and
 * extended (VP8X); bytes that are not such a header have none.
 */
class WebpHeaderTests {

    /** Real 1 by 1 pictures, as browsers' WebP feature tests use them: lossy, lossless, and extended with alpha. */
    private static final String LOSSY = "UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA";
    private static final String LOSSLESS = "UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==";
    private static final String EXTENDED = "UklGRkoAAABXRUJQVlA4WAoAAAAQAAAAAAAAAAAAQUxQSAwAAAARBxAR/Q9ERP8DAABW"
            + "UDggGAAAABQBAJ0BKgEAAQAAAP4AAA3AAP7mtQAAAA==";

    @ParameterizedTest
    @CsvSource({LOSSY, LOSSLESS, EXTENDED})
    void realPicturesOfEachKind_areMeasured(String base64) {
        assertThat(WebpHeader.dimensions(Base64.getDecoder().decode(base64))).containsExactly(1, 1);
    }

    @Nested
    class Headers {

        @Test
        void lossy_hasFourteenBitsOfWidthAndHeight_theScaleBitsLeftOut() {
            // The two highest bits of each are how the decoder scales the picture up, not its size.
            byte[] data = riff("VP8 ", 0x30, 0x01, 0x00, 0x9d, 0x01, 0x2a,
                    1024 & 0xff, 0xc0 | 1024 >> 8, 768 & 0xff, 0x40 | 768 >> 8);

            assertThat(WebpHeader.dimensions(data)).containsExactly(1024, 768);
        }

        @Test
        void lossy_withoutTheStartCodeOfAKeyFrame_isNotMeasured() {
            byte[] data = riff("VP8 ", 0x30, 0x01, 0x00, 0x9d, 0x01, 0x2b, 0x00, 0x04, 0x00, 0x03);

            assertThat(WebpHeader.dimensions(data)).isNull();
        }

        @Test
        void lossless_hasFourteenBitsEachOfWidthAndHeightLessOne() {
            int bits = 299 | 199 << 14 | 1 << 28; // and "has alpha", which is not the size
            byte[] data = riff("VP8L", 0x2f, bits & 0xff, bits >> 8 & 0xff, bits >> 16 & 0xff, bits >> 24 & 0xff);

            assertThat(WebpHeader.dimensions(data)).containsExactly(300, 200);
        }

        @Test
        void lossless_withoutItsSignature_isNotMeasured() {
            byte[] data = riff("VP8L", 0x2e, 0, 0, 0, 0);

            assertThat(WebpHeader.dimensions(data)).isNull();
        }

        @Test
        void extended_hasTheCanvasSizeLessOneInThreeBytesEach() {
            byte[] data = riff("VP8X", 0x10, 0, 0, 0,
                    4999 & 0xff, 4999 >> 8 & 0xff, 0, 2999 & 0xff, 2999 >> 8 & 0xff, 0);

            assertThat(WebpHeader.dimensions(data)).containsExactly(5000, 3000);
        }

        @Test
        void anotherKindOfFirstChunk_isNotMeasured() {
            assertThat(WebpHeader.dimensions(riff("ALPH", 0, 0, 0, 0, 0, 0, 0, 0, 0, 0))).isNull();
        }
    }

    @Test
    void otherBytes_orTooFewOfThem_areNotMeasured() {
        byte[] lossless = Base64.getDecoder().decode(LOSSLESS);
        byte[] notWebp = lossless.clone();
        notWebp[8] = 'A'; // "AEBP"
        byte[] notRiff = lossless.clone();
        notRiff[0] = 'X';

        assertThat(WebpHeader.dimensions(notWebp)).isNull();
        assertThat(WebpHeader.dimensions(notRiff)).isNull();
        assertThat(WebpHeader.dimensions(Arrays.copyOf(lossless, 29))).isNull();
        assertThat(WebpHeader.dimensions(new byte[0])).isNull();
    }

    @Test
    void imageService_measuresWebp_andRefusesOneTooLarge() {
        byte[] large = riff("VP8X", 0, 0, 0, 0, 19_999 & 0xff, 19_999 >> 8 & 0xff, 0, 99, 0, 0);
        byte[] small = Base64.getDecoder().decode(EXTENDED);

        assertThat(ImageService.dimensions(large)).containsExactly(20_000, 100);
        assertThat(ImageService.refusal(large)).contains("at most 16384");
        assertThat(ImageService.refusal(small)).isNull();
    }

    /** A WebP file's first 30 bytes: the RIFF header, a first chunk of the kind {@code fourcc}, and its first bytes. */
    private static byte[] riff(String fourcc, int... payload) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.writeBytes("RIFF".getBytes(StandardCharsets.US_ASCII));
        out.writeBytes(new byte[]{100, 0, 0, 0}); // the file's length less 8: not read
        out.writeBytes(("WEBP" + fourcc).getBytes(StandardCharsets.US_ASCII));
        out.writeBytes(new byte[]{50, 0, 0, 0}); // the chunk's length: not read
        for (int b : payload) {
            out.write(b);
        }
        return Arrays.copyOf(out.toByteArray(), 30);
    }
}
