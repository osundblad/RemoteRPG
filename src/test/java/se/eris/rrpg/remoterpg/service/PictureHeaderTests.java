package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.web.server.ResponseStatusException;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageOutputStream;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * The size of each kind of picture as a browser has it, and that a picture has none when it is not built as its kind
 * should be; and the limits the server sets on it.
 */
class PictureHeaderTests {

    @Nested
    class Gif {

        @ParameterizedTest
        @ValueSource(ints = {1, 3})
        void oneAsAProgramWritesItIsRead(int frames) throws IOException {
            assertThat(read(written(30, 20, frames))).isEqualTo(redrawn(30, 20));
        }

        @Test
        void itsSizeIsThatOfItsScreenHoweverSmallTheFrames() {
            assertThat(read(gif(9_000, 8_000, frame(0, 0, 1, 1)))).isEqualTo(redrawn(9_000, 8_000));
        }

        @Test
        void aFrameOutsideTheScreenWidensIt() {
            assertThat(read(gif(10, 10, frame(0, 0, 10, 10), frame(100, 200, 50, 60)))).isEqualTo(redrawn(150, 260));
        }

        @Test
        void colorTablesAndTheUsualExtensionsArePassedOver() {
            byte[] comment = {0x21, (byte) 0xfe, 3, 'a', 0x2c, 'b', 0};
            byte[] text = join(new byte[]{0x21, 0x01, 12}, new byte[12], new byte[]{1, 'a', 0});
            byte[] xmp = join(new byte[]{0x21, (byte) 0xff, 11}, ascii("XMP DataXMP"), new byte[]{1, 'a', 2, 'b', 'c', 0});
            byte[] colored = join(new byte[]{0x2c, 0, 0, 0, 0, 1, 0, 1, 0, (byte) 0x81}, new byte[12],
                    new byte[]{2, 2, 0x4c, 1, 0});

            assertThat(read(gif(5, 6, repeating(3), xmp, comment, timing(4), colored, text, timing(4), frame(0, 0, 7, 8))))
                    .isEqualTo(redrawn(7, 8));
            assertThat(read(gif(5, 6, repeating(5, 3), frame(0, 0, 5, 6)))).isEqualTo(redrawn(5, 6));
        }

        /** Browsers read different lengths of these, and so may find different frames after them. */
        @Test
        void oneWithAnExtensionOfAnOddLengthHasNone() {
            byte[] application = join(new byte[]{0x21, (byte) 0xff, 12}, ascii("NETSCAPE2.0x"), new byte[]{0});
            byte[] text = join(new byte[]{0x21, 0x01, 11}, new byte[12]);
            byte[] unknown = {0x21, 0x02, 1, 0, 0};
            for (byte[] odd : List.of(timing(0), timing(1), timing(3), timing(5), repeating(), repeating(1),
                    repeating(2), repeating(3, 1), application, text, unknown)) {
                assertThat(read(gif(5, 6, odd, frame(0, 0, 5, 6)))).isNull();
                assertThat(read(gif(5, 6, frame(0, 0, 5, 6), odd, frame(0, 0, 5, 6)))).isNull();
            }
        }

        @Test
        void oneCutAnywhereOrWithAnythingBetweenItsBlocksOrAfterItsEndHasNone() {
            byte[] whole = gif(1, 1, timing(4), frame(0, 0, 9, 8), repeating(3), frame(0, 0, 1, 1));

            assertThat(read(whole)).isNotNull();
            for (int length = 0; length < whole.length; length++) {
                assertThat(read(Arrays.copyOf(whole, length))).isNull();
            }
            assertThat(read(join(whole, new byte[]{0}))).isNull();
            assertThat(read(gif(1, 1, frame(0, 0, 1, 1), new byte[]{0}, frame(0, 0, 9, 9)))).isNull();
        }

        private static byte[] timing(int length) {
            return join(new byte[]{0x21, (byte) 0xf9, (byte) length}, new byte[length + 1]);
        }

        private static byte[] repeating(int... parts) {
            byte[] extension = join(new byte[]{0x21, (byte) 0xff, 11}, ascii("NETSCAPE2.0"));
            for (int length : parts) {
                extension = join(extension, new byte[]{(byte) length}, new byte[length]);
            }
            return join(extension, new byte[]{0});
        }
    }

    @Nested
    class WebP {

        @Test
        void oneWithTheAnimationFlagIsRedrawnAndHasTheSizeOfItsCanvas() {
            assertThat(read(webp(0x02, 5_000, 300))).isEqualTo(redrawn(5_000, 300));
            assertThat(read(webp(0x3e, 5_000, 300))).isEqualTo(redrawn(5_000, 300));
        }

        @Test
        void oneWithoutItIsStill() {
            assertThat(read(webp(0x10, 5_000, 300))).isEqualTo(still(5_000, 300));
        }

        @Test
        void oneCutInItsHeaderHasNone() {
            assertThat(read(Arrays.copyOf(webp(0x02, 5_000, 300), 29))).isNull();
        }
    }

    @Nested
    class Png {

        @Test
        void oneWithAnAnimationBeforeItsPictureIsRedrawn() {
            assertThat(read(png(5_000, 300, "gAMA", "acTL", "IDAT"))).isEqualTo(redrawn(5_000, 300));
        }

        @Test
        void oneWithoutItOrWithItAfterThePictureIsStill() {
            assertThat(read(png(5_000, 300, "gAMA", "IDAT"))).isEqualTo(still(5_000, 300));
            assertThat(read(png(5_000, 300, "IDAT", "acTL"))).isEqualTo(still(5_000, 300));
        }

        @Test
        void oneWithAnythingBeforeItsHeaderOrWithTwoOrWithoutAPictureHasNone() {
            byte[] picture = png(20, 10, "IDAT");
            byte[] chunk = {0, 0, 0, 4, 'C', 'g', 'B', 'I', 0x50, 0, 0x20, 2, 0x2b, (byte) 0xd5, (byte) 0xb3, 0x7f};

            assertThat(read(join(Arrays.copyOf(picture, 8), chunk, Arrays.copyOfRange(picture, 8, picture.length))))
                    .isNull();
            assertThat(read(png(20, 10, "IHDR", "IDAT"))).isNull();
            assertThat(read(png(20, 10, "gAMA"))).isNull();
        }

        @Test
        void oneWithAChunkLongerThanTheFileOrASizeOfNothingHasNone() {
            byte[] data = png(5_000, 300, "gAMA", "IDAT");
            data[33] = (byte) 0xff; // the first byte of the length of gAMA

            assertThat(read(data)).isNull();
            assertThat(read(png(0, 300, "IDAT"))).isNull();
            assertThat(read(png(300, -1, "IDAT"))).isNull();
        }
    }

    @Nested
    class Jpeg {

        private static final byte[] START = {(byte) 0xff, (byte) 0xd8};
        private static final byte[] DATA = segment(0xda, new byte[4]);

        @Test
        void oneAsAProgramWritesItIsRead() throws IOException {
            ByteArrayOutputStream jpeg = new ByteArrayOutputStream();
            ImageIO.write(new BufferedImage(40, 30, BufferedImage.TYPE_INT_RGB), "jpeg", jpeg);

            assertThat(read(jpeg.toByteArray())).isEqualTo(still(40, 30));
        }

        /** Java reads no size from these, and browsers show them. */
        @Test
        void oneWithAFaultyColorProfileOrDeeperColorsIsRead() {
            for (byte[] picture : List.of(
                    join(START, profile(1, 2), profile(1, 2), frameHeader(0xc0, 8, 300, 200), DATA),
                    join(START, profile(1, 2), profile(2, 3), frameHeader(0xc0, 8, 300, 200), DATA),
                    join(START, profile(1, 2), frameHeader(0xc2, 8, 300, 200), DATA),
                    join(START, frameHeader(0xc1, 12, 300, 200), DATA))) {
                assertThat(ImageService.dimensions(picture)).isNull();
                assertThat(read(picture)).isEqualTo(still(300, 200));
            }
        }

        @Test
        void tablesAndMarkersFilledUpArePassedOver() {
            byte[] tables = segment(0xc4, new byte[]{0, 1, 2, (byte) 0xff, (byte) 0xc0, 3, 4, 5, 6, 7, 8});

            assertThat(read(join(START, tables, new byte[]{(byte) 0xff, (byte) 0xff}, frameHeader(0xc0, 8, 50, 60),
                    segment(0xdb, new byte[9]), DATA))).isEqualTo(still(50, 60));
        }

        /** Browsers pass over some of these and stop at others, and so may find another size. */
        @Test
        void oneWithTwoFrameHeadersOrAnythingThatDoesNotBelongBeforeItsDataHasNone() {
            byte[] small = frameHeader(0xc0, 8, 5, 6);
            byte[] large = frameHeader(0xc0, 8, 5_000, 6_000);
            for (byte[] odd : List.of(large, new byte[]{0, 7}, marker(0x00), marker(0x01), marker(0xd0), marker(0xd8),
                    marker(0xd9), marker(0xc8), marker(0xf0), new byte[]{(byte) 0xff, (byte) 0xe5, 0, 1})) {
                assertThat(read(join(START, small, odd, DATA))).isNull();
                assertThat(read(join(START, odd, small, DATA))).isNull();
            }
        }

        @Test
        void oneCutBeforeItsDataOrWithoutASizeHasNone() {
            byte[] whole = join(START, profile(1, 1), frameHeader(0xc0, 8, 50, 60));

            for (int length = 0; length <= whole.length; length++) {
                assertThat(read(Arrays.copyOf(whole, length))).isNull();
            }
            assertThat(read(join(START, DATA))).isNull();
            assertThat(read(join(START, frameHeader(0xc0, 8, 50, 0), DATA))).isNull();
        }

        /** A part of a color profile, which says which one it is of how many. */
        private static byte[] profile(int number, int of) {
            return segment(0xe2, join(ascii("ICC_PROFILE\0"), new byte[]{(byte) number, (byte) of}, new byte[20]));
        }

        private static byte[] frameHeader(int marker, int bits, int width, int height) {
            return segment(marker, new byte[]{(byte) bits, (byte) (height >> 8), (byte) height, (byte) (width >> 8),
                    (byte) width, 1, 1, 0x11, 0});
        }

        private static byte[] segment(int marker, byte[] data) {
            int length = data.length + 2;
            return join(marker(marker), new byte[]{(byte) (length >> 8), (byte) length}, data);
        }

        private static byte[] marker(int marker) {
            return new byte[]{(byte) 0xff, (byte) marker};
        }
    }

    @ParameterizedTest
    @CsvSource({"4096, 4096, true, true", "4097, 1, true, false", "1, 4097, true, false",
            "4097, 4097, false, true", "16384, 16384, false, true", "16385, 1, false, false", "1, 16385, false, false"})
    void aPictureMayBeAsLargeAsItsLimitAndNoLarger(int width, int height, boolean redrawn, boolean taken) {
        List<byte[]> pictures = redrawn
                ? List.of(gif(width, height, frame(0, 0, 1, 1)), webp(0x02, width, height), png(width, height, "acTL", "IDAT"))
                : List.of(webp(0, width, height), png(width, height, "IDAT"));
        String limit = redrawn ? "The picture may be at most 4096 pixels wide and high, as a GIF or an animated picture"
                : "The picture may be at most 16384 pixels wide and high";
        for (byte[] picture : pictures) {
            if (taken) {
                ImageService.requireSize(picture, "The picture");
            } else {
                assertThatThrownBy(() -> ImageService.requireSize(picture, "The picture"))
                        .isInstanceOf(ResponseStatusException.class).hasMessageContaining(limit);
            }
        }
    }

    @Test
    void aPictureWithoutAClearSizeIsRefusedInWordsThatHelp() {
        for (byte[] unclear : List.of(ascii("GIF88a, and more"), ascii("not a picture"), new byte[0])) {
            assertThatThrownBy(() -> ImageService.requireSize(unclear, "The picture"))
                    .hasMessageContaining("The picture cannot be read; save it again in a picture program");
        }
    }

    private static PictureHeader.Size read(byte[] data) {
        return PictureHeader.read(data);
    }

    private static PictureHeader.Size redrawn(int width, int height) {
        return new PictureHeader.Size(width, height, true);
    }

    private static PictureHeader.Size still(int width, int height) {
        return new PictureHeader.Size(width, height, false);
    }

    /** A GIF as Java writes it. */
    private static byte[] written(int width, int height, int frames) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageWriter writer = ImageIO.getImageWritersByFormatName("gif").next();
        try (ImageOutputStream to = ImageIO.createImageOutputStream(out)) {
            writer.setOutput(to);
            writer.prepareWriteSequence(null);
            for (int i = 0; i < frames; i++) {
                BufferedImage picture = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
                picture.setRGB(i, i, 0xff8800);
                writer.writeToSequence(new IIOImage(picture, null, null), null);
            }
            writer.endWriteSequence();
        } finally {
            writer.dispose();
        }
        return out.toByteArray();
    }

    /** A GIF with a screen of this size, a color table of two, and these blocks. */
    private static byte[] gif(int width, int height, byte[]... blocks) {
        byte[] header = ByteBuffer.allocate(19).order(ByteOrder.LITTLE_ENDIAN)
                .put("GIF89a".getBytes(StandardCharsets.US_ASCII)).putShort((short) width).putShort((short) height)
                .put((byte) 0x80).array();
        return join(header, join(blocks), new byte[]{0x3b});
    }

    private static byte[] frame(int left, int top, int width, int height) {
        return ByteBuffer.allocate(15).order(ByteOrder.LITTLE_ENDIAN).put((byte) 0x2c)
                .putShort((short) left).putShort((short) top).putShort((short) width).putShort((short) height)
                .put((byte) 0).put(new byte[]{2, 2, 0x4c, 1, 0}).array();
    }

    /** The header of an extended WebP picture with these flags. */
    private static byte[] webp(int flags, int width, int height) {
        return ByteBuffer.allocate(30).order(ByteOrder.LITTLE_ENDIAN)
                .put("RIFF".getBytes(StandardCharsets.US_ASCII)).putInt(22)
                .put("WEBPVP8X".getBytes(StandardCharsets.US_ASCII)).putInt(10).putInt(flags)
                .putShort((short) (width - 1)).put((byte) ((width - 1) >> 16))
                .putShort((short) (height - 1)).put((byte) ((height - 1) >> 16)).array();
    }

    /** A PNG whose header says this size, with these chunks after it, eight bytes in each. */
    private static byte[] png(int width, int height, String... chunks) {
        ByteBuffer data = ByteBuffer.allocate(33 + 20 * chunks.length)
                .put(new byte[]{(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A})
                .putInt(13).put("IHDR".getBytes(StandardCharsets.US_ASCII)).putInt(width).putInt(height)
                .put(new byte[]{8, 0, 0, 0, 0}).putInt(0);
        for (String chunk : chunks) {
            data.putInt(8).put(chunk.getBytes(StandardCharsets.US_ASCII)).put(new byte[8]).putInt(0);
        }
        return data.array();
    }

    private static byte[] ascii(String text) {
        return text.getBytes(StandardCharsets.US_ASCII);
    }

    private static byte[] join(byte[]... parts) {
        ByteArrayOutputStream joined = new ByteArrayOutputStream();
        for (byte[] part : parts) {
            joined.writeBytes(part);
        }
        return joined.toByteArray();
    }
}
