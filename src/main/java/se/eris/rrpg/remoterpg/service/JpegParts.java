package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/**
 * The parts a JPEG consists of: segments, each a marker (0xff and what it is), its length and its data, and the
 * picture's data after each start of a pass over it. A file may hold more than its picture: a phone's photo has a
 * second picture, a map of how bright the first is, and sometimes a film, after its end or in a segment.
 */
final class JpegParts {

    private static final int START = 0xd8;
    private static final int END = 0xd9;
    private static final int PASS = 0xda;
    /** That all of a file is kept. */
    private static final int ALL = -1;

    private JpegParts() {
    }

    /**
     * The JPEG with only what its first picture needs: up to its end, and of what applications add only its color
     * profile, how its colors are written, and of a camera's notes how it is turned. Its picture is the same, bit by
     * bit. One that ends early, or goes on with something that is no part of a JPEG, is cut there. Any other file is
     * returned as it is, and so is a JPEG with nothing to leave out.
     */
    static byte[] firstPicture(byte[] data) {
        // Gone through twice, to hold no more in memory than the file and what is kept of it
        int length = isJpeg(data) ? copyFirstPicture(data, null) : ALL;
        if (length == ALL) {
            return data;
        }
        byte[] kept = new byte[length];
        copyFirstPicture(data, kept);
        return kept;
    }

    /**
     * Copies what {@link #firstPicture} keeps to {@code to}, unless that is null, and returns how long it is;
     * {@link #ALL}, and copies nothing, when there is nothing to leave out.
     */
    private static int copyFirstPicture(byte[] data, byte @Nullable [] to) {
        int length = 0;
        int from = 0; // what is before is copied or left out already
        int end = 2; // of the segment before, whose own last bytes may be 0xff
        boolean noted = false;
        int at = next(data, end);
        while (at < data.length && isSegment(marker(data, at)) && after(data, at) <= data.length) {
            int before = end;
            end = after(data, at);
            int next = next(data, end);
            boolean notes = marker(data, at) == 0xe1 && isNamed(data, at, "Exif\0");
            byte[] form = notes ? noted ? new byte[0] : turning(data, at) : form(data, at);
            noted |= notes;
            if (form != null && !Arrays.equals(data, at, end, form, 0, form.length)) {
                // With what is between it and the parts beside it, or a 0xff before it and what follows it could
                // make a marker that was none
                length = copy(data, from, withoutFill(data, Math.max(from, before), at), to, length);
                length = copy(form, 0, form.length, to, length);
                from = next;
            }
            at = next;
        }
        if (from == 0 && (at >= data.length || marker(data, at) == END && at + 2 == data.length)) {
            return ALL;
        }
        length = copy(data, from, withoutFill(data, Math.max(from, end), at), to, length);
        return copy(new byte[]{(byte) 0xff, (byte) END}, 0, 2, to, length);
    }

    /**
     * A segment that says only how the notes in this one turn the picture, also when they do not: Java takes the
     * colors of some for others when a file has no notes.
     */
    private static byte[] turning(byte[] data, int at) {
        byte[] notes = Exif.of(Exif.turning(data, Math.min(at + 10, after(data, at)), after(data, at)));
        return ByteBuffer.allocate(10 + notes.length).putShort((short) 0xffe1).putShort((short) (8 + notes.length))
                .put("Exif\0\0".getBytes(StandardCharsets.US_ASCII)).put(notes).array();
    }

    /** Copies these bytes to {@code to} from {@code at} on, unless that is null, and returns where they end there. */
    private static int copy(byte[] data, int from, int until, byte @Nullable [] to, int at) {
        if (to != null) {
            System.arraycopy(data, from, to, at, until - from);
        }
        return at + until - from;
    }

    /**
     * Where the bytes until {@code until} end without the 0xff they end with, as any number of them may stand before a
     * marker; not before {@code from}.
     */
    private static int withoutFill(byte[] data, int from, int until) {
        int end = until;
        while (end > from && (data[end - 1] & 0xff) == 0xff) {
            end--;
        }
        return end;
    }

    /** How many passes over its picture the JPEG's data takes: one, or some ten for one that sharpens as it loads. */
    static int passes(byte[] data) {
        int passes = 0;
        if (isJpeg(data)) {
            int at = next(data, 2);
            while (at < data.length && isSegment(marker(data, at))) {
                if (marker(data, at) == PASS) {
                    passes++;
                }
                at = next(data, after(data, at));
            }
        }
        return passes;
    }

    /**
     * Whether a program that shows the JPEG has to hold all of it until its last pass, rather than some rows at a
     * time: when it sharpens as it loads, or its first pass has only some of its colors. So does one whose first pass
     * is not found.
     */
    static boolean isHeldWhole(byte[] data) {
        if (!isJpeg(data)) {
            return false;
        }
        int colors = 0;
        int at = next(data, 2);
        while (at + 4 < data.length && isSegment(marker(data, at))) {
            int marker = marker(data, at);
            if (marker == PASS) {
                return (data[at + 4] & 0xff) < colors;
            }
            if (marker < 0xd0 && marker != 0xc4 && marker != 0xcc) { // a frame header
                if (marker % 4 == 2) {
                    return true;
                }
                colors = at + 9 < data.length ? data[at + 9] & 0xff : 0;
            }
            at = next(data, after(data, at));
        }
        return true;
    }

    private static boolean isJpeg(byte[] data) {
        return data.length > 2 && (data[0] & 0xff) == 0xff && marker(data, 0) == START;
    }

    /**
     * Where the next marker is from here on, past the picture's data and the marks in it (a 0xff of the data itself
     * has a zero after it); the length of the file when there is none.
     */
    private static int next(byte[] data, int from) {
        for (int at = from; at + 1 < data.length; at++) {
            if ((data[at] & 0xff) == 0xff) {
                int marker = marker(data, at);
                if (marker != 0 && marker != 0xff && marker != 0x01 && (marker < 0xd0 || marker > 0xd7)) {
                    return at;
                }
            }
        }
        return data.length;
    }

    private static int marker(byte[] data, int at) {
        return data[at + 1] & 0xff;
    }

    /** Where the segment that starts here ends, which may be past the end of the file. */
    private static int after(byte[] data, int at) {
        if (at + 4 > data.length) {
            return data.length + 1;
        }
        return at + 2 + Math.max(2, (data[at + 2] & 0xff) << 8 | data[at + 3] & 0xff);
    }

    /** Frame headers, tables, passes, what applications add and comments: what has a length. */
    private static boolean isSegment(int marker) {
        return marker >= 0xc0 && marker <= 0xcf && marker != 0xc8 || marker >= PASS && marker <= 0xdf
                || marker >= 0xe0 && marker <= 0xef || marker == 0xfe;
    }

    /**
     * How the segment is kept: null for as it is, and empty when it is left out, since it does not tell how the first
     * picture looks. Two of those that do may hold more, after what every reader takes.
     */
    private static byte @Nullable [] form(byte[] data, int at) {
        int marker = marker(data, at);
        return switch (marker) {
            case 0xe0 -> { // its shape, and a small copy, whose width and height are the last two bytes
                byte[] shape = start(data, at, "JFIF\0", 14);
                if (shape.length > 0) {
                    Arrays.fill(shape, shape.length - 2, shape.length, (byte) 0);
                }
                yield shape;
            }
            case 0xe2 -> isNamed(data, at, "ICC_PROFILE\0") ? null : new byte[0]; // its color profile
            case 0xee -> start(data, at, "Adobe", 12); // how its colors are written
            default -> marker < 0xe0 ? null : new byte[0];
        };
    }

    /** A segment of the first bytes of this one's data; empty when it has another name or less data. */
    private static byte[] start(byte[] data, int at, String name, int length) {
        if (!isNamed(data, at, name) || after(data, at) < at + 4 + length) {
            return new byte[0];
        }
        byte[] start = Arrays.copyOfRange(data, at, at + 4 + length);
        start[2] = 0;
        start[3] = (byte) (length + 2);
        return start;
    }

    private static boolean isNamed(byte[] data, int at, String name) {
        byte[] bytes = name.getBytes(StandardCharsets.US_ASCII);
        int from = at + 4;
        int to = Math.min(after(data, at), from + bytes.length);
        return Arrays.equals(data, from, Math.max(from, to), bytes, 0, bytes.length);
    }
}
