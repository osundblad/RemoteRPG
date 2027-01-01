package se.eris.rrpg.remoterpg;

import org.springframework.mock.web.MockMultipartFile;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.ImageService;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.HexFormat;
import java.util.UUID;
import java.util.zip.CRC32;

/** Tiny stand-in images for tests that need something stored. */
final class TestImages {

    private static final byte[] PNG_END = pngPart("IEND", new byte[0]);

    private TestImages() {
    }

    /**
     * An uploaded PNG file with the given filename. Its bytes are those of the filename's picture: the same for the
     * same name, which a campaign then keeps once, and others for another.
     */
    static MockMultipartFile png(String filename) {
        return new MockMultipartFile("file", filename, "image/png", pngBytes(filename));
    }

    /** The bytes of {@link #png}: a PNG's signature and header, then the filename in place of the picture's data. */
    static byte[] pngBytes(String filename) {
        return pngWithData(1, 1, filename.getBytes(StandardCharsets.UTF_8));
    }

    /** {@link #pngOfSize} with this as its data, which is no picture. */
    static byte[] pngWithData(int width, int height, byte[] data) {
        byte[] picture = pngOfSize(width, height);
        byte[] part = pngPart("IDAT", data);
        return ByteBuffer.allocate(picture.length + part.length).put(picture, 0, picture.length - PNG_END.length)
                .put(part).put(PNG_END).array();
    }

    /** A PNG of the size that has a color profile of so many bytes before its data. */
    static byte[] pngWithDataAfter(int width, int height, int profile) {
        byte[] png = pngWithData(width, height, new byte[9]);
        byte[] before = pngPart("iCCP", new byte[profile]);
        int header = 33; // the signature and the header's part
        return ByteBuffer.allocate(png.length + before.length).put(png, 0, header).put(before)
                .put(png, header, png.length - header).array();
    }

    /** One of a single pixel, its data told apart from that of another {@code which}. */
    static byte[] pngOfNumber(int which) {
        return pngWithData(1, 1, ByteBuffer.allocate(4).putInt(which).array());
    }

    /** A PNG file of this many bytes, its data told apart from that of another {@code which}. */
    static byte[] pngOfLength(int length, int which) {
        byte[] data = new byte[length - pngWithData(1, 1, new byte[0]).length];
        data[0] = (byte) which;
        return pngWithData(1, 1, data);
    }

    /** A part of a PNG file: its length, its name, its data and their checksum. */
    static byte[] pngPart(String name, byte[] data) {
        byte[] named = ByteBuffer.allocate(4 + data.length).put(name.getBytes(StandardCharsets.US_ASCII)).put(data)
                .array();
        CRC32 checksum = new CRC32();
        checksum.update(named);
        return ByteBuffer.allocate(8 + named.length).putInt(data.length).put(named).putInt((int) checksum.getValue())
                .array();
    }

    /**
     * The start of a JPEG, 4 by 3 pixels, whose color profile says it is the first part of two and has no second:
     * browsers show such a one, but Java does not read its size.
     */
    static byte[] unmeasured() {
        return HexFormat.of().parseHex("ffd8"
                + "ffe200124943435f50524f46494c450001020000"
                + "ffc0000b080003000401011100" + "ffda0008010100003f00");
    }

    /** {@link #unmeasured} with its end, as a whole file. */
    static byte[] jpeg() {
        return HexFormat.of().parseHex(HexFormat.of().formatHex(unmeasured()) + "ffd9");
    }

    /** A file as a phone writes: {@link #jpeg}, and after its end a second picture. */
    static byte[] jpegWithASecond() {
        byte[] jpeg = jpeg();
        return ByteBuffer.allocate(2 * jpeg.length).put(jpeg).put(jpeg).array();
    }

    /** An uploaded file of {@link #unmeasured}. */
    static MockMultipartFile unmeasured(String filename) {
        return new MockMultipartFile("file", filename, "image/jpeg", unmeasured());
    }

    /** Uploads a PNG picture named {@code name} to the campaign as its game master does; its id. */
    static UUID store(ImageService images, UUID sessionId, UUID gmId, String name, ImageType type) {
        return images.store(new ParticipantPrincipal(gmId, sessionId, Role.GM), sessionId, png(name + ".png"), type);
    }

    /**
     * A PNG's signature, a header declaring the size, data without pixels and its end: a picture that claims to be
     * that large, as the server reads it before decoding anything.
     */
    static byte[] pngOfSize(int width, int height) {
        ByteBuffer header = ByteBuffer.allocate(17);
        header.put("IHDR".getBytes(StandardCharsets.US_ASCII)).putInt(width).putInt(height)
                .put((byte) 8).put((byte) 0).put((byte) 0).put((byte) 0).put((byte) 0); // 8-bit gray
        CRC32 crc = new CRC32();
        crc.update(header.array());
        return ByteBuffer.allocate(8 + 4 + 17 + 4 + 12 + PNG_END.length)
                .put(new byte[]{(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A})
                .putInt(13).put(header.array()).putInt((int) crc.getValue())
                .putInt(0).put("IDAT".getBytes(StandardCharsets.US_ASCII)).putInt(0x35af061e) // empty, its checksum
                .put(PNG_END).array();
    }

    /** A GIF whose screen is that large, holding one frame of a single pixel. */
    static byte[] gifOfSize(int width, int height) {
        return ByteBuffer.allocate(35).order(ByteOrder.LITTLE_ENDIAN)
                .put("GIF89a".getBytes(StandardCharsets.US_ASCII)).putShort((short) width).putShort((short) height)
                .put(new byte[]{(byte) 0x80, 0, 0}).put(new byte[6]) // two colors, both black
                .put(new byte[]{0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0}).put(new byte[]{2, 2, 0x4c, 1, 0}).put((byte) 0x3b)
                .array();
    }

    /** Stores a background image for the campaign and returns its id. */
    static UUID storeBackground(ImageService images, ParticipantPrincipal gm, UUID sessionId) {
        return images.store(gm, sessionId, png("m.png"), ImageType.BACKGROUND);
    }
}
