package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.StoredImage;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Random;
import java.util.UUID;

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
