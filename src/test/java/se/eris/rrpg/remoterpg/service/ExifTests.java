package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.nio.ByteOrder;
import java.util.Arrays;
import java.util.Random;

import static org.assertj.core.api.Assertions.assertThat;

/** How a camera's notes say a picture is turned. */
class ExifTests {

    @ParameterizedTest
    @ValueSource(ints = {1, 2, 3, 4, 5, 6, 7, 8})
    void readsHowThePictureIsTurned_inEitherOrderOfBytes(int turning) {
        for (byte[] notes : new byte[][]{CameraNotes.turned(turning, ByteOrder.LITTLE_ENDIAN),
                CameraNotes.turned(turning, ByteOrder.BIG_ENDIAN), Exif.of(turning)}) {
            assertThat(turning(notes)).isEqualTo(turning);
        }
    }

    @ParameterizedTest
    @ValueSource(ints = {0, 9, 0xffff})
    void aTurnThatIsNoneIsUpright(int turning) {
        assertThat(turning(CameraNotes.turned(turning))).isEqualTo(Exif.UPRIGHT);
    }

    @Test
    void readsOnlyTheBytesOfTheNotes() {
        byte[] notes = Exif.of(6);
        byte[] among = Arrays.copyOf(notes, notes.length + 5);

        assertThat(Exif.turning(among, 0, notes.length)).isEqualTo(6);
        assertThat(Exif.turning(among, 0, 21)).isEqualTo(Exif.UPRIGHT);
    }

    /** Lists that start past the end, or say that they are longer than the notes, are no error. */
    @Test
    void damagedNotesAreUprightOrTurned_neverAnError() {
        byte[] whole = CameraNotes.turned(6);
        for (int length = 0; length <= whole.length; length++) {
            assertThat(turning(Arrays.copyOf(whole, length))).isIn(1, 6);
        }
        Random random = new Random(3);
        for (int i = 0; i < 200_000; i++) {
            byte[] notes = CameraNotes.turned(6, i % 2 == 0 ? ByteOrder.LITTLE_ENDIAN : ByteOrder.BIG_ENDIAN);
            for (int changes = 1 + random.nextInt(3); changes > 0; changes--) {
                notes[2 + random.nextInt(44)] = (byte) (random.nextBoolean() ? 0xff : random.nextInt());
            }
            assertThat(turning(notes)).isBetween(1, 8);
        }
    }

    private static int turning(byte[] notes) {
        return Exif.turning(notes, 0, notes.length);
    }
}
