package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;

import java.nio.ByteBuffer;

/**
 * The size a picture has in a browser, read from its bytes without decoding it. Browsers forgive faults in a picture,
 * each in its own way, and may so find another size than the server does; therefore only a picture built as its kind
 * should be is read, up to where nothing after can change its size, and any other has none.
 */
final class PictureHeader {

    private static final int GIF_HEADER_LENGTH = 13;
    /** A GIF frame's first byte, its place and size (two bytes for each of four numbers) and its flags. */
    private static final int GIF_FRAME_LENGTH = 10;
    private static final int GIF_FRAME = 0x2c;
    private static final int GIF_EXTENSION = 0x21;
    private static final int GIF_END = 0x3b;
    private static final String PNG_SIGNATURE = "\u0089PNG\r\n\u001a\n";
    private static final String PNG_HEADER = "\0\0\0\rIHDR";
    /** A PNG's signature, and its header: its length and name, 13 bytes and a checksum. */
    private static final int PNG_HEADER_END = 8 + 8 + 13 + 4;

    /** {@code redrawn} tells a picture that a browser may draw again and again, all of it for each frame. */
    record Size(int width, int height, boolean redrawn) {

        boolean isWithin(int side) {
            return width <= side && height <= side;
        }
    }

    private PictureHeader() {
    }

    /** The size of a PNG, JPEG, GIF or WebP picture, or null when it is not built as it should be. */
    static @Nullable Size read(byte[] data) {
        Size size;
        if (tag(data, 0, "GIF87a") || tag(data, 0, "GIF89a")) {
            size = gif(data);
        } else if (tag(data, 0, PNG_SIGNATURE + PNG_HEADER)) {
            size = png(data);
        } else if (tag(data, 0, "\u00ff\u00d8")) {
            size = jpeg(data);
        } else {
            size = webp(data);
        }
        return size == null || size.width() <= 0 || size.height() <= 0 ? null : size;
    }

    /**
     * The GIF's screen, widened to hold every frame. Every GIF counts as redrawn. One is read to its end, since any
     * frame may be the largest, and nothing may come after that.
     */
    private static @Nullable Size gif(byte[] data) {
        if (data.length < GIF_HEADER_LENGTH) {
            return null;
        }
        int width = littleEndian(data, 6);
        int height = littleEndian(data, 8);
        int at = GIF_HEADER_LENGTH + colorTable(data[10]);
        while (at > 0 && at < data.length) {
            switch (data[at]) {
                case GIF_FRAME -> {
                    if (at + GIF_FRAME_LENGTH > data.length) {
                        return null;
                    }
                    width = Math.max(width, littleEndian(data, at + 1) + littleEndian(data, at + 5));
                    height = Math.max(height, littleEndian(data, at + 3) + littleEndian(data, at + 7));
                    // Its color table and the byte before its data
                    at = afterParts(data, at + GIF_FRAME_LENGTH + colorTable(data[at + 9]) + 1, 1);
                }
                case GIF_EXTENSION -> at = afterExtension(data, at);
                case GIF_END -> {
                    return at == data.length - 1 ? new Size(width, height, true) : null;
                }
                default -> {
                    return null;
                }
            }
        }
        return null;
    }

    /** Where the GIF goes on after the extension that starts here; -1 when it is not one of those there are. */
    private static int afterExtension(byte[] data, int at) {
        if (at + 2 >= data.length) {
            return -1;
        }
        int length = data[at + 2] & 0xff;
        int after = at + 3 + length;
        return switch (data[at + 1] & 0xff) {
            case 0xf9 -> length == 4 && after < data.length && data[after] == 0 ? after + 1 : -1; // a frame's timing
            case 0xfe -> afterParts(data, at + 2, 1); // a comment
            case 0x01 -> length == 12 ? afterParts(data, after, 1) : -1; // a text
            case 0xff -> { // an application's own
                if (length != 11) {
                    yield -1;
                }
                boolean repeats = tag(data, at + 3, "NETSCAPE2.0") || tag(data, at + 3, "ANIMEXTS1.0");
                // How often to repeat takes three bytes, and browsers read them whatever the length says
                yield repeats && after < data.length && data[after] == 0 ? -1
                        : afterParts(data, after, repeats ? 3 : 1);
            }
            default -> -1;
        };
    }

    /**
     * Where the GIF goes on after the parts that start here, each with its length first, the last one empty; -1 when
     * the GIF ends before them, or one is shorter than {@code least}.
     */
    private static int afterParts(byte[] data, int from, int least) {
        int at = from;
        while (at < data.length && data[at] != 0) {
            int length = data[at] & 0xff;
            if (length < least) {
                return -1;
            }
            at += length + 1;
        }
        return at < data.length ? at + 1 : -1;
    }

    /** How many bytes the GIF color table takes that these flags tell of. */
    private static int colorTable(byte flags) {
        return (flags & 0x80) == 0 ? 0 : 3 << ((flags & 0x07) + 1);
    }

    /** The size the PNG's header gives; it is animated when it says so before the data of its picture. */
    private static @Nullable Size png(byte[] data) {
        ByteBuffer bytes = ByteBuffer.wrap(data);
        boolean animated = false;
        long at = PNG_HEADER_END;
        while (at + 8 <= data.length) {
            int chunk = (int) at;
            if (tag(data, chunk + 4, "IDAT")) {
                return new Size(bytes.getInt(16), bytes.getInt(20), animated);
            }
            if (tag(data, chunk + 4, "IHDR")) {
                return null;
            }
            animated |= tag(data, chunk + 4, "acTL");
            at += Integer.toUnsignedLong(bytes.getInt(chunk)) + 12; // its length, its name and its checksum
        }
        return null;
    }

    /**
     * The size in the JPEG's frame header, the only one before its data. A JPEG is a row of segments, each a marker
     * (0xff, any number of times, and what it is), its length and its data.
     */
    private static @Nullable Size jpeg(byte[] data) {
        Size size = null;
        int at = 2;
        while (at + 4 <= data.length && data[at] == (byte) 0xff) {
            int marker = data[at + 1] & 0xff;
            if (marker == 0xff) {
                at++;
                continue;
            }
            if (marker == 0xda) {
                return size; // the data
            }
            int length = bigEndian(data, at + 2);
            if (length < 2 || !isSegment(marker)) {
                return null;
            }
            if (isFrame(marker)) {
                if (size != null || length < 8 || at + 9 > data.length) {
                    return null;
                }
                // After its length and the bits of a color: the height, then the width
                size = new Size(bigEndian(data, at + 7), bigEndian(data, at + 5), false);
            }
            at += 2 + length;
        }
        return null;
    }

    /** Tables, frame headers, what applications add and comments: what may come before a JPEG's data. */
    private static boolean isSegment(int marker) {
        return marker >= 0xc0 && marker <= 0xcf && marker != 0xc8 || marker == 0xdb || marker == 0xdd
                || marker >= 0xe0 && marker <= 0xef || marker == 0xfe;
    }

    /** The markers of the frame headers, among which are those of two kinds of tables (0xc4 and 0xcc). */
    private static boolean isFrame(int marker) {
        return marker >= 0xc0 && marker <= 0xcf && marker != 0xc4 && marker != 0xcc;
    }

    /** The size of the WebP's canvas; without the second bit of an extended one's flags a browser shows no frames. */
    private static @Nullable Size webp(byte[] data) {
        int[] size = WebpHeader.dimensions(data);
        return size == null ? null : new Size(size[0], size[1], tag(data, 12, "VP8X") && (data[20] & 0x02) != 0);
    }

    /** Whether the bytes of {@code tag}, each a character of it, are there. */
    private static boolean tag(byte[] data, int at, String tag) {
        if (at + tag.length() > data.length) {
            return false;
        }
        for (int i = 0; i < tag.length(); i++) {
            if ((data[at + i] & 0xff) != tag.charAt(i)) {
                return false;
            }
        }
        return true;
    }

    private static int littleEndian(byte[] data, int at) {
        return data[at] & 0xff | (data[at + 1] & 0xff) << 8;
    }

    private static int bigEndian(byte[] data, int at) {
        return (data[at] & 0xff) << 8 | data[at + 1] & 0xff;
    }
}
