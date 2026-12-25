package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.List;
import java.util.Random;
import java.util.zip.CRC32;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.fail;
import static se.eris.rrpg.remoterpg.service.JpegPictures.join;

/** What is kept of a PNG file: what tells how its picture looks. */
class PngPartsTests {

    private static final byte[] SIGNATURE = {(byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'};
    private static final byte[] HEADER = part("IHDR", 0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0);
    private static final byte[] DATA = part("IDAT", 1, 2, 3);
    private static final byte[] END = part("IEND");
    private static final byte[] PICTURE = join(SIGNATURE, HEADER, DATA, END);
    private static final byte[] NOTES = part("eXIf", CameraNotes.turned(6));
    private static final byte[] TURNED = part("eXIf", Exif.of(6));

    @Test
    void aPictureWithNothingMoreInItsFileIsTheSameFile() {
        byte[] whole = join(SIGNATURE, HEADER, part("cICP", 1), part("iCCP", 1), part("sRGB", 0), part("gAMA", 1),
                part("cHRM", 1), part("sBIT", 1), part("mDCV", 1), part("cLLI", 1), TURNED, part("acTL", 1),
                part("fcTL", 1), part("PLTE", 1), part("tRNS", 1), DATA, DATA, part("fcTL", 1), part("fdAT", 1), END);

        assertThat(PngParts.pictureOnly(whole)).isSameAs(whole);
    }

    @Test
    void textsTimesAndWhatIsUnknownAreLeftOut_beforeThePictureAndAfterIt() {
        for (String name : List.of("tEXt", "zTXt", "iTXt", "tIME", "pHYs", "caBX", "gmAP", "vpAg", "teXt")) {
            byte[] added = part(name, PICTURE);
            assertThat(PngParts.pictureOnly(join(SIGNATURE, HEADER, added, added, DATA, added, END)))
                    .as(name).isEqualTo(PICTURE);
        }
    }

    @Test
    void ofACamerasNotesOnlyHowThePictureIsTurnedIsKept() {
        assertThat(PngParts.pictureOnly(join(SIGNATURE, HEADER, NOTES, DATA, NOTES, END)))
                .isEqualTo(join(SIGNATURE, HEADER, TURNED, DATA, END));
        assertThat(PngParts.pictureOnly(join(SIGNATURE, HEADER, part("eXIf", CameraNotes.turned(1)), DATA, END)))
                .isEqualTo(PICTURE);
        assertThat(PngParts.pictureOnly(join(SIGNATURE, HEADER, part("eXIf"), DATA, END))).isEqualTo(PICTURE);
    }

    /** Chrome draws the last row of a picture only when something follows its data. */
    @Test
    void whatIsLeftOutAfterTheDataLeavesAnEnd() {
        for (byte[] rest : List.of(Arrays.copyOf(END, 8), Arrays.copyOf(END, 11), part("tEXt", 1), part("SEcR", 1),
                Arrays.copyOf(NOTES, 30), new byte[20])) {
            assertThat(PngParts.pictureOnly(join(SIGNATURE, HEADER, DATA, rest))).isEqualTo(PICTURE);
        }
    }

    /** Such a one may lack the rest of its data, and with an end after it Chrome would not show what there is. */
    @Test
    void aPictureThatStopsAfterAPartOfItsDataGetsNoEnd() {
        byte[] stops = join(SIGNATURE, HEADER, DATA);

        assertThat(PngParts.pictureOnly(stops)).isSameAs(stops);
        assertThat(PngParts.pictureOnly(join(stops, new byte[3]))).isEqualTo(stops);
        byte[] beforeAFrame = join(stops, part("fcTL", 1));
        assertThat(PngParts.pictureOnly(beforeAFrame)).isSameAs(beforeAFrame);
        for (int length : new int[]{8, 11, 13}) {
            byte[] cut = join(stops, Arrays.copyOf(DATA, length));
            assertThat(PngParts.pictureOnly(cut)).isSameAs(cut);
        }
    }

    /** As Xcode writes a PNG for an app: its data is another, and without that part it would be taken for a PNG. */
    @Test
    void aPictureWithAPartThatEveryReaderHasToKnowIsCutThere() {
        assertThat(PngParts.pictureOnly(join(SIGNATURE, part("CgBI", 1), HEADER, DATA, END))).isEqualTo(SIGNATURE);
        assertThat(PngParts.pictureOnly(join(SIGNATURE, HEADER, part("SEcR", 1), DATA, END)))
                .isEqualTo(join(SIGNATURE, HEADER));
    }

    @Test
    void theEndHoldsNothing() {
        assertThat(PngParts.pictureOnly(join(SIGNATURE, HEADER, DATA, part("IEND", 1, 2, 3)))).isEqualTo(PICTURE);
    }

    @Test
    void whatFollowsTheEndIsLeftOut() {
        for (byte[] more : List.of(PICTURE, new byte[]{0}, NOTES)) {
            assertThat(PngParts.pictureOnly(join(PICTURE, more))).isEqualTo(PICTURE);
        }
    }

    @Test
    void aPictureCutShortKeepsWhatThereIsOfIt() {
        byte[] whole = join(SIGNATURE, HEADER, part("tEXt", 1), DATA);

        assertThat(PngParts.pictureOnly(Arrays.copyOf(whole, whole.length - 2)))
                .isEqualTo(join(SIGNATURE, HEADER, Arrays.copyOf(DATA, DATA.length - 2)));
        assertThat(PngParts.pictureOnly(join(SIGNATURE, HEADER, DATA, Arrays.copyOf(NOTES, 30))))
                .isEqualTo(PICTURE);
        assertThat(PngParts.pictureOnly(SIGNATURE)).isSameAs(SIGNATURE);
    }

    /** Files put together at random, with lengths that are wrong. */
    @Test
    void whatIsKeptHasNothingMoreToLeaveOut() {
        List<byte[]> parts = List.of(HEADER, DATA, END, NOTES, TURNED, part("tEXt", 1, 2), part("fdAT", 1), part("a1 b", 1),
                new byte[]{0, 0, 0}, new byte[]{(byte) 0xff, (byte) 0xff, (byte) 0xff, (byte) 0xff, 'I', 'D', 'A', 'T'},
                new byte[]{0x7f, (byte) 0xff, (byte) 0xff, (byte) 0xff, 't', 'E', 'X', 't'});
        Random random = new Random(4);
        for (int i = 0; i < 200_000; i++) {
            byte[] file = SIGNATURE;
            for (int count = random.nextInt(8); count > 0; count--) {
                file = join(file, parts.get(random.nextInt(parts.size())));
            }
            file = Arrays.copyOf(file, Math.max(8, file.length - random.nextInt(4)));
            byte[] kept = PngParts.pictureOnly(file);
            if (PngParts.pictureOnly(kept) != kept || kept.length > file.length + 12
                    || new String(kept, StandardCharsets.ISO_8859_1).contains(CameraNotes.SECRET)
                    && !new String(file, StandardCharsets.ISO_8859_1).contains("\u00ff\u00ff\u00ff\u00ffIDAT")) {
                fail(HexFormat.of().formatHex(file) + " became " + HexFormat.of().formatHex(kept));
            }
        }
    }

    private static byte[] part(String name, int... data) {
        byte[] bytes = new byte[data.length];
        for (int i = 0; i < data.length; i++) {
            bytes[i] = (byte) data[i];
        }
        return part(name, bytes);
    }

    private static byte[] part(String name, byte[] data) {
        byte[] named = join(name.getBytes(StandardCharsets.US_ASCII), data);
        CRC32 checksum = new CRC32();
        checksum.update(named);
        return ByteBuffer.allocate(8 + named.length).putInt(data.length).put(named).putInt((int) checksum.getValue())
                .array();
    }
}
