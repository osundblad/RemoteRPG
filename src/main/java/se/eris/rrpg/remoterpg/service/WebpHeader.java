package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;

/**
 * The width and height of a WebP picture, read from its header: Java has no reader for WebP, and the server never
 * decodes one, but its size is in the first thirty bytes. A WebP file is a RIFF file whose first chunk says which
 * kind it is: {@code VP8 } (lossy), {@code VP8L} (lossless) or {@code VP8X} (extended: animation, transparency or
 * metadata, with the size of its canvas).
 */
final class WebpHeader {

    /** The bytes of the header up to the end of the size in each kind of first chunk. */
    private static final int HEADER_LENGTH = 30;

    private WebpHeader() {
    }

    /** The picture's width and height, or null when the bytes are not a WebP picture whose size can be read. */
    static int @Nullable [] dimensions(byte[] data) {
        if (data.length < HEADER_LENGTH || !tag(data, 0, "RIFF") || !tag(data, 8, "WEBP")) {
            return null;
        }
        if (tag(data, 12, "VP8 ")) {
            // A key frame: a three-byte frame tag, the start code 9d 01 2a, then 14 bits of width and of height.
            if ((data[23] & 0xff) != 0x9d || (data[24] & 0xff) != 0x01 || (data[25] & 0xff) != 0x2a) {
                return null;
            }
            return new int[]{littleEndian(data, 26, 2) & 0x3fff, littleEndian(data, 28, 2) & 0x3fff};
        }
        if (tag(data, 12, "VP8L")) {
            // The signature 2f, then 14 bits of width less one and 14 bits of height less one.
            if ((data[20] & 0xff) != 0x2f) {
                return null;
            }
            int bits = littleEndian(data, 21, 4);
            return new int[]{(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1};
        }
        if (tag(data, 12, "VP8X")) {
            // Flags and three reserved bytes, then 24 bits of canvas width less one and of height less one.
            return new int[]{littleEndian(data, 24, 3) + 1, littleEndian(data, 27, 3) + 1};
        }
        return null;
    }

    private static boolean tag(byte[] data, int at, String tag) {
        for (int i = 0; i < tag.length(); i++) {
            if (data[at + i] != tag.charAt(i)) {
                return false;
            }
        }
        return true;
    }

    private static int littleEndian(byte[] data, int at, int length) {
        int value = 0;
        for (int i = length - 1; i >= 0; i--) {
            value = (value << 8) | (data[at + i] & 0xff);
        }
        return value;
    }
}
