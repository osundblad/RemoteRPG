package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.w3c.dom.Element;
import org.w3c.dom.NodeList;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageTypeSpecifier;
import javax.imageio.ImageWriter;
import javax.imageio.metadata.IIOMetadata;
import javax.imageio.stream.ImageOutputStream;
import java.awt.Color;
import java.awt.image.BufferedImage;
import java.awt.image.DataBufferInt;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.List;
import java.util.Random;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.fail;
import static se.eris.rrpg.remoterpg.service.JpegPictures.END;
import static se.eris.rrpg.remoterpg.service.JpegPictures.START;
import static se.eris.rrpg.remoterpg.service.JpegPictures.frameHeader;
import static se.eris.rrpg.remoterpg.service.JpegPictures.join;
import static se.eris.rrpg.remoterpg.service.JpegPictures.marker;
import static se.eris.rrpg.remoterpg.service.JpegPictures.segment;

/** What is kept of a JPEG file: its first picture, and what tells how that looks. */
class JpegPartsTests {

    private static final byte[] SIZE = frameHeader(0xc0, 8, 60, 60);
    /** A pass and its data, with a 0xff of the data's own, a mark in it, and markers' names without a 0xff. */
    private static final byte[] DATA = join(segment(0xda, new byte[]{1, 1, 0, 0, 63, 0}),
            new byte[]{5, (byte) 0xff, 0, (byte) 0xd9, 6, (byte) 0xff, (byte) 0xd0, 7, (byte) 0xe1});
    private static final byte[] PICTURE = join(START, SIZE, DATA, END);
    private static final byte[] SHAPE = segment(0xe0, join(ascii("JFIF\0"), new byte[]{1, 1, 0, 0, 1, 0, 1, 0, 0}));
    private static final byte[] COLORS = segment(0xee, join(ascii("Adobe"), new byte[]{0, 100, 0, 0, 0, 0, 1}));
    private static final byte[] NOTES = segment(0xe1, join(ascii("Exif\0\0"), CameraNotes.turned(6)));
    /** What is kept of {@link #NOTES}: only how the picture is turned. */
    private static final byte[] TURNED = segment(0xe1, join(ascii("Exif\0\0"), Exif.of(6)));
    private static final byte[] UPRIGHT = segment(0xe1, join(ascii("Exif\0\0"), Exif.of(1)));

    @Test
    void aPictureWithNothingMoreInItsFileIsTheSameFile() {
        byte[] whole = join(START, SHAPE, TURNED, named(0xe2, "ICC_PROFILE\0"),
                COLORS, segment(0xdb, new byte[65]), SIZE, segment(0xc4, new byte[18]), DATA,
                segment(0xc4, new byte[18]), DATA, END);

        assertThat(JpegParts.firstPicture(whole)).isSameAs(whole);
    }

    @Test
    void whatFollowsThePictureIsLeftOut() {
        for (byte[] more : List.of(PICTURE, new byte[]{0}, ascii("a film"), join(new byte[]{1, 2}, PICTURE, PICTURE))) {
            assertThat(JpegParts.firstPicture(join(PICTURE, more))).isEqualTo(PICTURE);
        }
    }

    @Test
    void aSecondPictureOrAnUnknownMarkerInPlaceOfTheEndEndsThePicture() {
        byte[] open = join(START, SIZE, DATA);

        for (byte[] odd : List.of(PICTURE, marker(0xf0), marker(0xc8), marker(0x02))) {
            assertThat(JpegParts.firstPicture(join(open, odd, DATA, END))).isEqualTo(PICTURE);
        }
    }

    /** What applications add may point to another picture, or hold one, before the data and between passes. */
    @Test
    void whatApplicationsAddIsLeftOut_butForWhatTellsHowThePictureLooks() {
        for (byte[] added : List.of(named(0xe1, "http://ns.adobe.com/xap/1.0/\0"), named(0xe2, "MPF\0"),
                named(0xe2, "urn:iso:std:iso:ts:21496:-1\0"), named(0xe0, "JFXX\0"), segment(0xef, PICTURE),
                segment(0xfe, PICTURE), segment(0xe1, ascii("Exif")), segment(0xe1, new byte[0]),
                named(0xe0, "JFIF\0"), named(0xee, "Adobe"))) {
            assertThat(JpegParts.firstPicture(join(START, added, SIZE, added, added, DATA, END))).isEqualTo(PICTURE);
            assertThat(JpegParts.firstPicture(join(START, SIZE, DATA, added, DATA, END)))
                    .isEqualTo(join(START, SIZE, DATA, DATA, END));
        }
    }

    /** A 0xff before what is left out would make a marker with what follows it: a pass, or the end and more after it. */
    @Test
    void leavingAPartOutMakesNoPartOfWhatIsAroundIt() {
        byte[] fill = {(byte) 0xff};
        byte[] left = segment(0xfe, new byte[0]);
        byte[] pass = Arrays.copyOfRange(DATA, 1, DATA.length);
        byte[] end = Arrays.copyOfRange(END, 1, END.length);

        for (byte[] file : List.of(join(START, SIZE, DATA, fill, left, pass, END),
                join(START, SIZE, DATA, fill, fill, left, left, pass, END),
                join(START, SIZE, DATA, fill, fill, left, fill, left, pass, END),
                join(START, SIZE, DATA, fill, left, end, PICTURE, END),
                join(START, SIZE, DATA, fill, left))) {
            byte[] kept = JpegParts.firstPicture(file);
            assertThat(JpegParts.passes(kept)).isEqualTo(1);
            assertThat(JpegParts.firstPicture(kept)).isSameAs(kept);
        }
    }

    /** The last bytes of a part that is kept are its own, also when they look like the start of a marker. */
    @Test
    void aPartThatIsKeptKeepsItsLastBytes_beforeOneLeftOut() {
        byte[] full = {1, (byte) 0xff, (byte) 0xff};
        byte[] left = segment(0xfe, PICTURE);
        byte[] profile = segment(0xe2, join(ascii("ICC_PROFILE\0"), full));
        byte[] table = segment(0xdb, full);
        byte[] pass = segment(0xda, full);

        assertThat(JpegParts.firstPicture(join(START, profile, left, table, left, left, SIZE, pass, left, pass, END, left)))
                .isEqualTo(join(START, profile, table, SIZE, pass, pass, END));
        assertThat(JpegParts.firstPicture(join(START, SIZE, table, PICTURE))).isEqualTo(join(START, SIZE, table, END));
    }

    @Test
    void ofACamerasNotesOnlyHowThePictureIsTurnedIsKept() {
        byte[] upright = segment(0xe1, join(ascii("Exif\0\0"), CameraNotes.turned(1)));

        assertThat(JpegParts.firstPicture(join(START, NOTES, SIZE, NOTES, DATA, END)))
                .isEqualTo(join(START, TURNED, SIZE, DATA, END));
        for (byte[] notes : List.of(upright, named(0xe1, "Exif\0"), named(0xe1, "Exif\0\u007f"))) {
            assertThat(JpegParts.firstPicture(join(START, notes, SIZE, DATA, END)))
                    .isEqualTo(join(START, UPRIGHT, SIZE, DATA, END));
        }
        assertThat(JpegParts.firstPicture(join(START, SIZE, DATA, marker(0xff), NOTES, new byte[]{1}, DATA, END)))
                .isEqualTo(join(START, SIZE, DATA, TURNED, DATA, END));
    }

    /** Java takes the colors for red, green and blue when such a file has no notes, whatever they say. */
    @Test
    void aPictureWithNotesAloneKeepsItsColorsInJava() throws IOException {
        byte[] file = withNotesAlone();

        int before = ImageIO.read(new ByteArrayInputStream(file)).getRGB(8, 8);
        int after = ImageIO.read(new ByteArrayInputStream(JpegParts.firstPicture(file))).getRGB(8, 8);

        assertThat(new Color(before).getRed()).isGreaterThan(180);
        assertThat(after).isEqualTo(before);
    }

    /** An even red JPEG with upright notes in place of its shape, and with unusual numbers for its three colors. */
    private static byte[] withNotesAlone() throws IOException {
        BufferedImage red = new BufferedImage(16, 16, BufferedImage.TYPE_INT_RGB);
        Arrays.fill(((DataBufferInt) red.getRaster().getDataBuffer()).getData(), 0xc83c1e);
        ImageWriter writer = ImageIO.getImageWritersByFormatName("jpeg").next();
        IIOMetadata metadata = writer.getDefaultImageMetadata(ImageTypeSpecifier.createFromRenderedImage(red), null);
        Element root = (Element) metadata.getAsTree("javax_imageio_jpeg_image_1.0");
        NodeList colors = root.getElementsByTagName("componentSpec");
        for (int i = 0; i < colors.getLength(); i++) {
            ((Element) colors.item(i)).setAttribute("HsamplingFactor", "1");
            ((Element) colors.item(i)).setAttribute("VsamplingFactor", "1");
        }
        metadata.setFromTree("javax_imageio_jpeg_image_1.0", root);
        ByteArrayOutputStream jpeg = new ByteArrayOutputStream();
        try (ImageOutputStream out = ImageIO.createImageOutputStream(jpeg)) {
            writer.setOutput(out);
            writer.write(null, new IIOImage(red, null, metadata), null);
        } finally {
            writer.dispose();
        }
        String hex = HexFormat.of().formatHex(jpeg.toByteArray());
        Matcher shape = Pattern.compile("^ffd8ffe00010.{28}").matcher(hex);
        assertThat(shape.find()).isTrue();
        String named = hex.substring(shape.end())
                .replaceFirst("(ffc00011.{12})01(.{4})02(.{4})03", "$100$201$302")
                .replaceFirst("(ffda000c03)01(..)02(..)03", "$100$201$302");
        return HexFormat.of().parseHex("ffd8" + HexFormat.of().formatHex(segment(0xe1,
                join(ascii("Exif\0\0"), CameraNotes.turned(1)))) + named);
    }

    /** The first may hold a small copy of the picture, as it was before a part of it was cut away. */
    @Test
    void whatTellsThePicturesShapeAndColorsHoldsNothingMore() {
        byte[] withCopy = segment(0xe0, join(ascii("JFIF\0"), new byte[]{1, 1, 0, 0, 1, 0, 1, 1, 1, 9, 9, 9}));
        byte[] withText = segment(0xee, join(ascii("Adobe"), new byte[]{0, 100, 0, 0, 0, 0, 1}, ascii("text")));

        assertThat(JpegParts.firstPicture(join(START, withCopy, withText, SIZE, DATA, END)))
                .isEqualTo(join(START, SHAPE, COLORS, SIZE, DATA, END));
    }

    /** Files put together at random from parts, bytes that matter between them, and any end. */
    @Test
    void thePartsKeptAreTheSame_andNoOthers() {
        Random random = new Random(2);
        byte[] between = {(byte) 0xff, (byte) 0xff, 0, 1, (byte) 0xd0, 7};
        int[] markers = {0xc0, 0xc4, 0xda, 0xda, 0xdb, 0xe0, 0xe1, 0xe1, 0xe2, 0xee, 0xef, 0xfe, 0xfe, 0xd9, 0xd8, 0xf0};
        List<byte[]> whole = List.of(NOTES, NOTES, UPRIGHT, SHAPE, COLORS, segment(0xe0, join(ascii("JFIF\0"), new byte[11])),
                segment(0xee, join(ascii("Adobe"), new byte[9])));
        List<String> names = List.of("Exif\0", "ICC_PROFILE\0", "JFIF\0", "Adobe", "MPF\0", "");
        for (int i = 0; i < 200_000; i++) {
            byte[] file = START;
            for (int parts = random.nextInt(8); parts > 0; parts--) {
                byte[] own = new byte[random.nextInt(4)];
                for (int j = 0; j < own.length; j++) {
                    own[j] = between[random.nextInt(between.length)];
                }
                byte[] loose = Arrays.copyOf(new byte[]{between[random.nextInt(between.length)],
                        between[random.nextInt(between.length)]}, random.nextInt(3));
                file = join(file, random.nextInt(4) == 0 ? whole.get(random.nextInt(whole.size())) : segment(markers[random.nextInt(markers.length)],
                        join(ascii(names.get(random.nextInt(names.size()))), own)), loose);
            }
            byte[] kept = JpegParts.firstPicture(file);
            if (!needed(kept).equals(needed(file)) || JpegParts.firstPicture(kept) != kept) {
                fail(HexFormat.of().formatHex(file) + " became " + HexFormat.of().formatHex(kept));
            }
        }
    }

    /** The parts of the first picture that tell how it looks, found by going through the file byte by byte. */
    private static List<String> needed(byte[] file) {
        List<String> parts = new ArrayList<>();
        String hex = HexFormat.of().formatHex(file);
        boolean noted = false;
        int at = 2;
        while (at + 4 <= file.length) {
            int marker = file[at + 1] & 0xff;
            if (file[at] != (byte) 0xff || marker <= 1 || marker == 0xff || marker >= 0xd0 && marker <= 0xd7) {
                at++;
                continue;
            }
            int end = at + 2 + Math.max(2, (file[at + 2] & 0xff) * 256 + (file[at + 3] & 0xff));
            if (marker == 0xd8 || marker == 0xd9 || marker == 0xf0 || end > file.length) {
                break;
            }
            String part = hex.substring(2 * at, 2 * end);
            if (part.matches("ffe1....4578696600.*")) {
                if (!noted) {
                    boolean turned = part.equals(HexFormat.of().formatHex(NOTES))
                            || part.equals(HexFormat.of().formatHex(TURNED));
                    parts.add(turned ? HexFormat.of().formatHex(TURNED) : HexFormat.of().formatHex(UPRIGHT));
                }
                noted = true;
            } else if (part.matches("ffe0....4a46494600.{18,}")) {
                parts.add("ffe00010" + part.substring(8, 32) + "0000");
            } else if (part.matches("ffee....41646f6265.{14,}")) {
                parts.add("ffee000e" + part.substring(8, 32));
            } else if (marker < 0xe0 || part.matches("ffe2....4943435f50524f46494c4500.*")) {
                parts.add(part);
            }
            at = end;
        }
        return parts;
    }

    /** Files put together at random from the bytes that matter. */
    @Test
    void whatIsKeptHasNothingMoreToLeaveOut_andNoMorePasses() {
        int[] bytes = {0xff, 0xff, 0xff, 0xda, 0xd9, 0xd8, 0xfe, 0xe2, 0xc4, 0xd0, 0xf0, 0x01, 0, 0, 2, 3, 4, 7};
        Random random = new Random(1);
        for (int i = 0; i < 300_000; i++) {
            byte[] some = new byte[random.nextInt(30)];
            for (int j = 0; j < some.length; j++) {
                some[j] = (byte) bytes[random.nextInt(bytes.length)];
            }
            byte[] file = join(START, SIZE, DATA, some);
            byte[] kept = JpegParts.firstPicture(file);
            if (JpegParts.firstPicture(kept) != kept || JpegParts.passes(kept) > JpegParts.passes(file)) {
                fail(HexFormat.of().formatHex(some));
            }
        }
    }

    @Test
    void aPictureCutShortKeepsWhatThereIsOfIt() {
        byte[] whole = join(START, named(0xef, "more"), SIZE, DATA, segment(0xc4, new byte[18]), DATA, END);

        for (int length = 0; length < whole.length; length++) {
            byte[] kept = JpegParts.firstPicture(Arrays.copyOf(whole, length));
            assertThat(kept).hasSizeLessThanOrEqualTo(length + 2);
            assertThat(JpegParts.firstPicture(kept)).as("nothing more to leave out").isSameAs(kept);
        }
        byte[] cut = join(START, SIZE, DATA);
        assertThat(JpegParts.firstPicture(cut)).isSameAs(cut);
    }

    @Test
    void otherFilesAreLeftAsTheyAre() {
        for (byte[] other : List.of(new byte[0], START, ascii("GIF89a"), join(new byte[]{0}, PICTURE, PICTURE))) {
            assertThat(JpegParts.firstPicture(other)).isSameAs(other);
            assertThat(JpegParts.passes(other)).isZero();
        }
    }

    @Test
    void passesAreCountedToTheEndOfThePicture() {
        assertThat(JpegParts.passes(PICTURE)).isEqualTo(1);
        assertThat(JpegParts.passes(join(START, segment(0xef, PICTURE), SIZE, DATA, DATA, DATA, END, DATA)))
                .isEqualTo(3);
    }

    @Test
    void onlyAPictureThatSharpensAsItLoads_orWhoseFirstPassLacksColors_isHeldWhole() {
        byte[] threeColors = segment(0xc0, new byte[]{8, 0, 60, 0, 60, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0});
        byte[] allThree = join(segment(0xda, new byte[]{3, 1, 0, 2, 0, 3, 0, 0, 63, 0}), new byte[]{5});

        assertThat(JpegParts.isHeldWhole(PICTURE)).isFalse();
        assertThat(JpegParts.isHeldWhole(join(START, segment(0xc4, new byte[18]), threeColors, allThree, END))).isFalse();
        assertThat(JpegParts.isHeldWhole(join(START, threeColors, DATA, END))).isTrue();
        for (int marker : new int[]{0xc2, 0xc6, 0xca, 0xce}) {
            assertThat(JpegParts.isHeldWhole(join(START, frameHeader(marker, 8, 60, 60), DATA, END))).isTrue();
        }
        for (byte[] other : List.of(new byte[0], START, ascii("GIF89a"))) {
            assertThat(JpegParts.isHeldWhole(other)).isFalse();
        }
    }

    /** Java fills in what is missing of a file that ends at any place, and holds the picture for it. */
    @Test
    void aPictureCutShortIsHeldWholeAsTheWholeOneIs() {
        byte[] whole = join(START, segment(0xc0, new byte[]{8, 0, 60, 0, 60, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0}),
                DATA, END);

        for (int length = START.length + 1; length <= whole.length; length++) {
            assertThat(JpegParts.isHeldWhole(Arrays.copyOf(whole, length))).as("%d bytes", length).isTrue();
        }
    }

    @ParameterizedTest
    @ValueSource(ints = {1, 10, 100})
    void aPictureOfAsManyPassesAsProgramsWriteIsTaken(int passes) {
        ImageService.requireSize(JpegPictures.ofPasses(64, 64, passes), "The picture");
    }

    @Test
    void aPictureOfManyMorePassesIsRefused() {
        byte[] picture = JpegPictures.ofPasses(64, 64, 101);

        assertThatThrownBy(() -> ImageService.requireSize(picture, "The picture"))
                .hasMessageContaining("The picture cannot be read; save it again in a picture program");
    }

    private static byte[] named(int marker, String name) {
        return segment(marker, join(ascii(name), new byte[]{1, 2, 3}));
    }

    private static byte[] ascii(String text) {
        return text.getBytes(StandardCharsets.US_ASCII);
    }
}
