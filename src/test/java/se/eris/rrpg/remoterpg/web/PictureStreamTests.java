package se.eris.rrpg.remoterpg.web;

import org.apache.catalina.connector.ClientAbortException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Random;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** A picture is read from the database as it is sent, a piece at a time. */
class PictureStreamTests {

    private static final int PIECE = PictureStream.PIECE;

    /** The pieces asked for, each as "from+length". */
    private final List<String> asked = new ArrayList<>();

    @ParameterizedTest
    @ValueSource(ints = {0, 1, PIECE - 1, PIECE, PIECE + 1, 3 * PIECE, 3 * PIECE + 7})
    void thePiecesTogetherAreThePicture(int size) throws IOException {
        byte[] picture = picture(size);

        PictureStream stream = stream(picture);

        assertThat(stream.size()).isEqualTo(size);
        assertThat(stream.readAllBytes()).isEqualTo(picture);
        assertThat(stream.read()).isEqualTo(-1);
        assertThat(asked).hasSize((size + PIECE - 1) / PIECE);
    }

    @Test
    void theNextPieceIsReadOnlyOnceTheLastOneIsSent() throws IOException {
        PictureStream stream = stream(picture(2 * PIECE + 5));
        assertThat(asked).containsExactly("0+" + PIECE);

        assertThat(stream.readNBytes(PIECE)).hasSize(PIECE);
        assertThat(asked).hasSize(1);

        assertThat(stream.read()).isNotEqualTo(-1);
        assertThat(asked).containsExactly("0+" + PIECE, PIECE + "+" + PIECE);

        stream.readAllBytes();
        assertThat(asked).hasSize(3).last().isEqualTo(2 * PIECE + "+5");
    }

    @Test
    void aByteAtATimeIsThePictureToo() throws IOException {
        byte[] picture = {0, 1, -1, -128, 127};
        PictureStream stream = stream(picture);

        for (byte each : picture) {
            assertThat(stream.read()).isEqualTo(each & 0xff);
        }
        assertThat(stream.read()).isEqualTo(-1);
        assertThat(stream.read(new byte[3], 1, 0)).isZero();
    }

    @Test
    void aPictureGoneBeforeItsFirstPiece_isNotFound() {
        assertThatThrownBy(() -> new PictureStream(10, (_, _) -> null))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        e -> assertThat(e.getStatusCode().value()).isEqualTo(404));
    }

    /** The answer has begun and said how long it is, so it is cut off, as when the client has gone. */
    @Test
    void aPictureDeletedWhileItIsSent_isCutOff() throws IOException {
        PictureStream stream = new PictureStream(2 * PIECE, (from, length) -> from == 0 ? new byte[length] : null);
        stream.readNBytes(PIECE);

        assertThatThrownBy(stream::read).isInstanceOf(ClientAbortException.class);
    }

    @Test
    void aPieceThatCannotBeRead_cutsThePictureOff() throws IOException {
        PictureStream stream = new PictureStream(2 * PIECE, (from, length) -> {
            if (from > 0) {
                throw new IllegalStateException("no connection");
            }
            return new byte[length];
        });
        stream.readNBytes(PIECE);

        assertThatThrownBy(stream::read).isInstanceOf(ClientAbortException.class)
                .hasMessage("no connection").hasNoCause(); // which would be answered, into the picture
    }

    private PictureStream stream(byte[] picture) {
        return new PictureStream(picture.length, (from, length) -> {
            asked.add(from + "+" + length);
            return Arrays.copyOfRange(picture, from, from + length);
        });
    }

    private static byte[] picture(int size) {
        byte[] bytes = new byte[size];
        new Random(1).nextBytes(bytes);
        return bytes;
    }
}
