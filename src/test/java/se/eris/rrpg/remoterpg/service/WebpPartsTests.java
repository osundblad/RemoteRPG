package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.List;
import java.util.Random;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.fail;
import static se.eris.rrpg.remoterpg.service.JpegPictures.join;

/** What is kept of a WebP file: what tells how its picture looks. */
class WebpPartsTests {

    private static final byte[] LOSSY = part("VP8 ", new byte[]{0, 0, 0, (byte) 0x9d, 1, 0x2a, 4, 0, 3, 0, 9});
    private static final byte[] LOSSLESS = part("VP8L", new byte[]{0x2f, 3, (byte) 0x80, 0, 0, 9, 9, 9, 9, 9});
    /** The data of a frame: where it stands and how long, then its picture. */
    private static final byte[] FRAME = join(new byte[16], part("ALPH", new byte[3]), LOSSY);
    private static final byte[] NOTES = part("EXIF", CameraNotes.turned(6));
    private static final byte[] TURNED = part("EXIF", Exif.of(6));
    private static final byte[] EDITING = part("XMP ", ascii("Secret text"));

    @Test
    void aPictureWithNothingMoreInItsFileIsTheSameFile() {
        for (byte[] whole : List.of(webp(LOSSY), webp(LOSSLESS),
                webp(extended(0x30), part("ICCP", new byte[3]), part("ALPH", new byte[5]), LOSSY),
                webp(extended(0x02), part("ANIM", new byte[6]), part("ANMF", FRAME), part("ANMF", FRAME)),
                webp(extended(0x08), LOSSY, TURNED))) {
            assertThat(WebpParts.pictureOnly(whole)).isSameAs(whole);
        }
    }

    @Test
    void textsAndWhatIsUnknownAreLeftOut_andNoLongerAnnounced() {
        assertThat(WebpParts.pictureOnly(webp(extended(0x34), EDITING, part("ICCP", new byte[3]), part("ABCD", LOSSY),
                LOSSY, EDITING))).isEqualTo(webp(extended(0x30), part("ICCP", new byte[3]), LOSSY));
        assertThat(WebpParts.pictureOnly(webp(LOSSY, EDITING, LOSSY))).isEqualTo(webp(LOSSY));
    }

    /** A frame has parts of its own, among them what some program may add. */
    @Test
    void ofAFrameOnlyItsPictureIsKept() {
        byte[] full = part("ANMF", join(new byte[16], EDITING, part("ALPH", new byte[3]), NOTES, LOSSY, LOSSY, EDITING));

        assertThat(WebpParts.pictureOnly(webp(extended(0x06), part("ANIM", new byte[6]), full, part("ANMF", FRAME), full)))
                .isEqualTo(webp(extended(0x02), part("ANIM", new byte[6]), part("ANMF", FRAME), part("ANMF", FRAME),
                        part("ANMF", FRAME)));
    }

    @Test
    void aPartHasNoRoomForMore_andOnlyTheFirstOfItsKindIsKept() {
        byte[] picture = webp(extended(0), LOSSY);

        assertThat(WebpParts.pictureOnly(webp(extended(0), LOSSY, LOSSY, LOSSLESS, extended(0)))).isEqualTo(picture);
        for (int more : new int[]{1, 2, 7}) {
            byte[] longer = part("VP8X", join(new byte[]{2, 0, 0, 0, 3, 0, 0, 2, 0, 0}, new byte[more]));
            assertThat(WebpParts.pictureOnly(webp(longer, part("ANIM", new byte[6 + more]), part("ANMF", FRAME))))
                    .isEqualTo(webp(extended(2), part("ANIM", new byte[6]), part("ANMF", FRAME)));
        }
        assertThat(WebpParts.pictureOnly(webp(part("VP8X", new byte[9]), LOSSY))).as("no size").isEqualTo(webp());
    }

    @Test
    void aFrameWithoutAPictureIsLeftOut() {
        byte[] empty = part("ANMF", join(new byte[16], part("VP8?", new byte[4])));

        assertThat(WebpParts.pictureOnly(webp(extended(2), empty, part("ANMF", FRAME), part("ANMF", new byte[3]))))
                .isEqualTo(webp(extended(2), part("ANMF", FRAME)));
    }

    @Test
    void ofACamerasNotesOnlyHowThePictureIsTurnedIsKept() {
        assertThat(WebpParts.pictureOnly(webp(extended(0x0c), LOSSY, NOTES, EDITING, NOTES)))
                .isEqualTo(webp(extended(0x08), LOSSY, TURNED));
        assertThat(WebpParts.pictureOnly(webp(extended(0x08), LOSSY,
                part("EXIF", join(ascii("Exif\0\0"), CameraNotes.turned(6))))))
                .as("with the name they have in a JPEG").isEqualTo(webp(extended(0x08), LOSSY, TURNED));
        for (byte[] upright : List.of(part("EXIF", CameraNotes.turned(1)), part("EXIF", new byte[0]))) {
            assertThat(WebpParts.pictureOnly(webp(extended(0x08), LOSSY, upright)))
                    .isEqualTo(webp(extended(0), LOSSY));
        }
    }

    @Test
    void whatFollowsTheFilesOwnLengthIsLeftOut() {
        for (byte[] whole : List.of(webp(LOSSY), webp(extended(0), LOSSY))) {
            assertThat(WebpParts.pictureOnly(join(whole, NOTES))).isEqualTo(whole);
        }
    }

    @Test
    void aPictureCutShortKeepsWhatThereIsOfIt() {
        byte[] whole = webp(extended(4), EDITING, LOSSLESS);
        byte[] without = webp(extended(0), LOSSLESS);

        assertThat(WebpParts.pictureOnly(Arrays.copyOf(whole, whole.length - 3)))
                .isEqualTo(Arrays.copyOf(without, without.length - 3));

        byte[] frame = webp(extended(2), part("ANMF", join(new byte[16], EDITING, LOSSY)));
        byte[] frameWithout = webp(extended(2), part("ANMF", join(new byte[16], LOSSY)));
        assertThat(WebpParts.pictureOnly(Arrays.copyOf(frame, frame.length - 3)))
                .isEqualTo(Arrays.copyOf(frameWithout, frameWithout.length - 3));
    }

    /** Files put together at random, with lengths that are wrong. */
    @Test
    void whatIsKeptHasNothingMoreToLeaveOut_andSaysHowLongItIs() {
        List<byte[]> parts = List.of(extended(0x0c), extended(0), LOSSY, LOSSLESS, NOTES, TURNED, EDITING,
                part("ANMF", new byte[17]), part("ANMF", join(FRAME, EDITING)), part("ANMF", join(FRAME, NOTES, new byte[1])),
                part("ICCP", new byte[1]), new byte[]{0}, ascii("VP8X\0\0\0\0"),
                new byte[]{'V', 'P', '8', ' ', (byte) 0xff, (byte) 0xff, (byte) 0xff, (byte) 0xff},
                new byte[]{'E', 'X', 'I', 'F', (byte) 0xff, (byte) 0xff, (byte) 0xff, 0x7f});
        Random random = new Random(5);
        for (int i = 0; i < 200_000; i++) {
            byte[][] some = new byte[random.nextInt(7)][];
            for (int j = 0; j < some.length; j++) {
                some[j] = parts.get(j == 0 && random.nextBoolean() ? 0 : random.nextInt(parts.size()));
            }
            byte[] file = webp(some);
            if (random.nextInt(4) == 0) {
                file[4] = (byte) random.nextInt();
            }
            file = Arrays.copyOf(file, Math.max(12, file.length + 2 - random.nextInt(5)));
            byte[] kept = WebpParts.pictureOnly(file);
            boolean whole = !new String(file, StandardCharsets.ISO_8859_1).contains("\u00ff\u00ff\u00ff");
            if (WebpParts.pictureOnly(kept) != kept || kept.length > file.length + 1
                    || whole && new String(kept, StandardCharsets.ISO_8859_1).contains("Secret")) {
                fail(HexFormat.of().formatHex(file) + " became " + HexFormat.of().formatHex(kept));
            }
        }
    }

    private static byte[] ascii(String text) {
        return text.getBytes(StandardCharsets.US_ASCII);
    }

    private static byte[] extended(int flags) {
        return part("VP8X", new byte[]{(byte) flags, 0, 0, 0, 3, 0, 0, 2, 0, 0});
    }

    private static byte[] part(String name, byte[] data) {
        return ByteBuffer.allocate(8 + data.length + data.length % 2).order(ByteOrder.LITTLE_ENDIAN)
                .put(ascii(name)).putInt(data.length).put(data).array();
    }

    private static byte[] webp(byte[]... parts) {
        byte[] all = join(parts);
        return ByteBuffer.allocate(12 + all.length).order(ByteOrder.LITTLE_ENDIAN)
                .put(ascii("RIFF")).putInt(4 + all.length).put(ascii("WEBP")).put(all).array();
    }
}
