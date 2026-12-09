package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class ImageReadersTests {

    @ParameterizedTest
    @ValueSource(strings = {"png", "jpeg", "gif", "bmp"})
    void aPictureIsReadWithTheReaderOfItsFormat(String format) throws IOException {
        byte[] data = encode(new BufferedImage(30, 20, BufferedImage.TYPE_INT_RGB), format);

        String read = ImageReaders.read(data, reader -> reader.getFormatName().toLowerCase(Locale.ROOT) + " "
                + reader.getWidth(0) + "x" + reader.getHeight(0));

        assertThat(read).isEqualTo(format + " 30x20");
    }

    @Test
    void whatNoReaderKnowsReadsAsNull_withoutAskingForIt() throws IOException {
        AtomicReference<ImageReader> asked = new AtomicReference<>();

        Object read = ImageReaders.read("not a picture".getBytes(StandardCharsets.UTF_8), reader -> {
            asked.set(reader);
            return "read";
        });

        assertThat(read).isNull();
        assertThat(asked).hasNullValue();
    }

    @Test
    void theReaderIsSetToThePicture() throws IOException {
        byte[] data = encode(new BufferedImage(4, 4, BufferedImage.TYPE_INT_RGB), "png");

        Object input = ImageReaders.read(data, ImageReader::getInput);

        assertThat(input).isNotNull();
    }

    @Test
    void aFailureOfTheReadIsPassedOn() throws IOException {
        byte[] data = encode(new BufferedImage(4, 4, BufferedImage.TYPE_INT_RGB), "png");

        assertThatThrownBy(() -> ImageReaders.read(data, reader -> {
            throw new IOException("broken");
        })).isInstanceOf(IOException.class).hasMessage("broken");
    }

    private static byte[] encode(BufferedImage image, String format) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(image, format, out);
        return out.toByteArray();
    }
}
