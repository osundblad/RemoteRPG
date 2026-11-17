package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.StoredImage;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Random;
import java.util.UUID;
import java.util.zip.CRC32;

import static org.assertj.core.api.Assertions.assertThat;

class ThumbnailsTests {

    private final Thumbnails thumbnails = new Thumbnails();

    @Test
    void aBigMapBecomesASmallJpegWithItsShorterSideAtTheSize() throws IOException {
        StoredImage map = image("image/png", encode(noise(2000, 1000, false), "png"));

        Thumbnails.Thumbnail thumbnail = thumbnails.of(map, 100);

        assertThat(thumbnail.contentType()).isEqualTo("image/jpeg");
        BufferedImage decoded = decode(thumbnail.data());
        assertThat(decoded.getHeight()).isEqualTo(128); // 100 is rounded up to one of the handed out sizes
        assertThat(decoded.getWidth()).isEqualTo(256);
        assertThat(thumbnail.data().length).isLessThan(map.getData().length / 10);
    }

    @Test
    void transparencyIsKeptAsPng() throws IOException {
        StoredImage token = image("image/png", encode(noise(800, 800, true), "png"));

        Thumbnails.Thumbnail thumbnail = thumbnails.of(token, 64);

        assertThat(thumbnail.contentType()).isEqualTo("image/png");
        BufferedImage decoded = decode(thumbnail.data());
        assertThat(decoded.getWidth()).isEqualTo(64);
        assertThat(decoded.getColorModel().hasAlpha()).isTrue();
    }

    @Test
    void smallImagesAreNeverScaledUp() throws IOException {
        StoredImage icon = image("image/png", encode(noise(40, 40, false), "png"));

        BufferedImage decoded = decode(thumbnails.of(icon, 128).data());

        assertThat(decoded.getWidth()).isEqualTo(40);
    }

    @Test
    void imagesTheJdkCannotReadAreServedAsTheyAre() {
        byte[] webp = {'R', 'I', 'F', 'F', 0, 0, 0, 0, 'W', 'E', 'B', 'P', 1, 2, 3};
        StoredImage image = image("image/webp", webp);

        Thumbnails.Thumbnail thumbnail = thumbnails.of(image, 64);

        assertThat(thumbnail.contentType()).isEqualTo("image/webp");
        assertThat(thumbnail.data()).isEqualTo(webp);
    }

    @Test
    void originalsAreNeverCached_soLargeUndecodableUploadsCannotFillTheMemory() {
        byte[] webp = {'R', 'I', 'F', 'F', 0, 0, 0, 0, 'W', 'E', 'B', 'P', 1, 2, 3};
        StoredImage image = image("image/webp", webp);

        assertThat(thumbnails.of(image, 64)).isNotSameAs(thumbnails.of(image, 64));
    }

    @Test
    void anImageThatWouldTakeTooManyPixelsToDecodeIsNotDecoded() throws IOException {
        // Only the header: one pixel wide and a hundred million high. Subsampling cannot shrink the one pixel, so
        // decoding it would take a hundred million pixels. Without the limit, reading would start and fail (or run
        // out of memory with real pixel data).
        byte[] bomb = pngHeader(1, 100_000_000);

        assertThat(Thumbnails.read(bomb, 64)).isNull();
        Thumbnails.Thumbnail thumbnail = thumbnails.of(image("image/png", bomb), 64);
        assertThat(thumbnail.data()).isEqualTo(bomb);
    }

    @Test
    void aLargeMapIsSubsampledBelowThePixelLimit() {
        // A 20000 x 20000 map read for a 512 thumbnail skips 19 of every 20 pixels.
        int step = 20_000 / (512 * 2);
        assertThat(Thumbnails.decodedPixels(20_000, 20_000, step)).isLessThan(Thumbnails.MAX_DECODED_PIXELS);
        assertThat(Thumbnails.decodedPixels(1, 100_000_000, 1)).isGreaterThan(Thumbnails.MAX_DECODED_PIXELS);
        assertThat(Thumbnails.decodedPixels(10, 10, 3)).isEqualTo(16);
    }

    @Test
    void theSameThumbnailIsReused() throws IOException {
        StoredImage map = image("image/png", encode(noise(600, 400, false), "png"));

        assertThat(thumbnails.of(map, 120)).isSameAs(thumbnails.of(map, 128));
    }

    @Test
    void sizesAreRoundedUpAndCapped() {
        assertThat(Thumbnails.snap(1)).isEqualTo(64);
        assertThat(Thumbnails.snap(80)).isEqualTo(128);
        assertThat(Thumbnails.snap(256)).isEqualTo(256);
        assertThat(Thumbnails.snap(5000)).isEqualTo(512);
    }

    /** The PNG signature and a header chunk declaring the size, without any pixel data. */
    private static byte[] pngHeader(int width, int height) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(new byte[]{(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A});
        ByteBuffer header = ByteBuffer.allocate(17);
        header.put("IHDR".getBytes(StandardCharsets.US_ASCII)).putInt(width).putInt(height)
                .put((byte) 8).put((byte) 0).put((byte) 0).put((byte) 0).put((byte) 0); // 8-bit grey
        CRC32 crc = new CRC32();
        crc.update(header.array());
        out.write(ByteBuffer.allocate(4).putInt(13).array());
        out.write(header.array());
        out.write(ByteBuffer.allocate(4).putInt((int) crc.getValue()).array());
        return out.toByteArray();
    }

    private static StoredImage image(String contentType, byte[] data) {
        StoredImage image = new StoredImage(UUID.randomUUID(), "test", ImageType.BACKGROUND, contentType, data);
        image.setId(UUID.randomUUID());
        return image;
    }

    /** Random pixels, which compress badly, so a full-size PNG is clearly bigger than its thumbnail. */
    private static BufferedImage noise(int width, int height, boolean alpha) {
        BufferedImage image = new BufferedImage(width, height,
                alpha ? BufferedImage.TYPE_INT_ARGB : BufferedImage.TYPE_INT_RGB);
        Random random = new Random(42);
        for (int y = 0; y < height; y++) {
            for (int x = 0; x < width; x++) {
                image.setRGB(x, y, alpha ? random.nextInt() : random.nextInt() | 0xff000000);
            }
        }
        return image;
    }

    private static byte[] encode(BufferedImage image, String format) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(image, format, out);
        return out.toByteArray();
    }

    private static BufferedImage decode(byte[] data) throws IOException {
        return ImageIO.read(new ByteArrayInputStream(data));
    }
}
