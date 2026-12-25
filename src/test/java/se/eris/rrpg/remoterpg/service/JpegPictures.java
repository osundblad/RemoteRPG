package se.eris.rrpg.remoterpg.service;

import java.io.ByteArrayOutputStream;
import java.util.Arrays;

/** JPEGs written byte by byte, for tests of what a program would not write. */
final class JpegPictures {

    static final byte[] START = {(byte) 0xff, (byte) 0xd8};
    static final byte[] END = {(byte) 0xff, (byte) 0xd9};

    private JpegPictures() {
    }

    /** An even gray JPEG that Java reads, its data written in this many passes, all but the first adding nothing. */
    static byte[] ofPasses(int width, int height, int passes) {
        int blocks = ((width + 7) / 8) * ((height + 7) / 8);
        byte[] ones = new byte[65];
        Arrays.fill(ones, 1, 65, (byte) 1);
        ByteArrayOutputStream jpeg = new ByteArrayOutputStream();
        jpeg.writeBytes(join(START, segment(0xdb, ones), frameHeader(0xc2, 8, width, height),
                // One code each, of a single zero bit: no difference, and for the later passes 16,384 empty blocks
                segment(0xc4, table(0, 0)), segment(0xc4, table(0x10, 0xe0))));
        jpeg.writeBytes(join(segment(0xda, new byte[]{1, 1, 0, 0, 0, 0}), new byte[(blocks + 7) / 8]));
        for (int i = 1; i < passes; i++) {
            byte band = (byte) (1 + (i - 1) % 63);
            jpeg.writeBytes(join(segment(0xda, new byte[]{1, 1, 0, band, band, 0}),
                    new byte[((blocks + 16_383) / 16_384 * 15 + 7) / 8]));
        }
        jpeg.writeBytes(END);
        return jpeg.toByteArray();
    }

    /** An even gray JPEG that Java reads, of the most common kind: all of its data in one pass, block after block. */
    static byte[] even(int width, int height) {
        int blocks = ((width + 7) / 8) * ((height + 7) / 8);
        byte[] ones = new byte[65];
        Arrays.fill(ones, 1, 65, (byte) 1);
        return join(START, segment(0xdb, ones), frameHeader(0xc0, 8, width, height),
                segment(0xc4, table(0, 0)), segment(0xc4, table(0x10, 0)),
                segment(0xda, new byte[]{1, 1, 0, 0, 63, 0}), new byte[(2 * blocks + 7) / 8], END);
    }

    private static byte[] table(int which, int value) {
        byte[] table = new byte[18];
        table[0] = (byte) which;
        table[1] = 1;
        table[17] = (byte) value;
        return table;
    }

    /** The header of a picture of one color. */
    static byte[] frameHeader(int marker, int bits, int width, int height) {
        return segment(marker, new byte[]{(byte) bits, (byte) (height >> 8), (byte) height, (byte) (width >> 8),
                (byte) width, 1, 1, 0x11, 0});
    }

    static byte[] segment(int marker, byte[] data) {
        int length = data.length + 2;
        return join(marker(marker), new byte[]{(byte) (length >> 8), (byte) length}, data);
    }

    static byte[] marker(int marker) {
        return new byte[]{(byte) 0xff, (byte) marker};
    }

    static byte[] join(byte[]... parts) {
        ByteArrayOutputStream joined = new ByteArrayOutputStream();
        for (byte[] part : parts) {
            joined.writeBytes(part);
        }
        return joined.toByteArray();
    }
}
