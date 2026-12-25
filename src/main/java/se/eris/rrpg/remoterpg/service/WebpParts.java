package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/**
 * The parts of a WebP file, each a name of four characters, its length and its data, filled up to an even length. A
 * simple one has its picture alone; an extended one starts with a part that says what else there is.
 */
final class WebpParts {

    /** The file's own name and length, and that it is a WebP picture. */
    private static final int HEADER_LENGTH = 12;
    private static final int PART_HEADER_LENGTH = 8;
    /** The most a file can say its length is, in 32 bits and even. */
    private static final long MAX_LENGTH = 0xfffffffeL;
    private static final int FLAGS = HEADER_LENGTH + PART_HEADER_LENGTH;
    private static final int HAS_NOTES = 0x08;
    private static final int HAS_EDITING = 0x04;
    /** What a frame has before its parts: its place, its size and how long it is shown. */
    private static final int FRAME_HEADER_LENGTH = 16;
    /** Of the first part of an extended one: what else there is, and its size. */
    private static final int EXTENSION_LENGTH = 10;
    private static final Set<String> STILL = Set.of("VP8 ", "VP8L");

    private WebpParts() {
    }

    static boolean isWebp(byte[] data) {
        return data.length >= HEADER_LENGTH && name(data, 0).equals("RIFF") && name(data, 8).equals("WEBP");
    }

    /** The WebP with only what tells how it looks: without texts and notes, but for how it is turned. */
    static byte[] pictureOnly(byte[] data) {
        return KeptParts.of(data, kept -> keepPicture(data, kept));
    }

    private static void keepPicture(byte[] data, KeptParts kept) {
        ByteBuffer bytes = ByteBuffer.wrap(data).order(ByteOrder.LITTLE_ENDIAN);
        int fileEnd = (int) Math.min(data.length, PART_HEADER_LENGTH + Integer.toUnsignedLong(bytes.getInt(4)));
        kept.keep(0, HEADER_LENGTH);
        long length = HEADER_LENGTH;
        Set<String> seen = new HashSet<>();
        boolean extended = false;
        boolean turned = false;
        int at = HEADER_LENGTH;
        while (at + PART_HEADER_LENGTH <= fileEnd) {
            String name = name(data, at);
            long partLength = Integer.toUnsignedLong(bytes.getInt(at + 4));
            long end = at + PART_HEADER_LENGTH + partLength;
            long filled = end + partLength % 2;
            boolean whole = end <= fileEnd;
            if (at == HEADER_LENGTH) {
                extended = name.equals("VP8X") && partLength >= EXTENSION_LENGTH && whole;
                if (!extended && !STILL.contains(name)) {
                    break;
                }
            }
            byte[] form = null; // as it is
            if (whole && name.equals("EXIF")) {
                int turning = seen.add(name) ? turning(data, at + PART_HEADER_LENGTH, (int) end) : Exif.UPRIGHT;
                turned |= turning != Exif.UPRIGHT;
                form = turning == Exif.UPRIGHT ? new byte[0] : part(name, Exif.of(turning));
            } else if (name.equals("ANMF")) {
                int from = at + PART_HEADER_LENGTH;
                int until = (int) Math.min(end, fileEnd);
                int frameLength = keepFrame(data, from, until, null);
                int leftOut = until - from - frameLength;
                if (frameLength == 0) {
                    form = new byte[0];
                } else if (leftOut > 0) {
                    long said = partLength - leftOut;
                    kept.add(partHeader(name, (int) said));
                    keepFrame(data, from, until, kept);
                    kept.add(new byte[whole ? (int) (said % 2) : 0]);
                    length += PART_HEADER_LENGTH + said + said % 2;
                    at = (int) Math.min(filled, fileEnd);
                    continue;
                }
            } else if (!isNeeded(name, seen)) {
                form = new byte[0];
            } else if (whole && lengthOf(name) < partLength) {
                int from = at + PART_HEADER_LENGTH;
                form = part(name, Arrays.copyOfRange(data, from, from + lengthOf(name)));
            }
            if (form == null) {
                kept.keep(at, (int) Math.min(filled, fileEnd));
                if (end == fileEnd && filled > end) {
                    kept.add(new byte[1]);
                }
                length += filled - at;
            } else {
                kept.keepAs(at, (int) Math.min(end, fileEnd), form);
                length += form.length;
            }
            if (filled >= fileEnd || !extended) {
                break;
            }
            at = (int) filled;
        }
        // As long as its parts say, also when it is cut short: a browser then shows what there is
        int said = (int) Math.min(length - PART_HEADER_LENGTH, MAX_LENGTH);
        kept.set(4, ByteBuffer.allocate(4).order(ByteOrder.LITTLE_ENDIAN).putInt(said).array());
        if (extended) {
            int flags = data[FLAGS] & ~(HAS_NOTES | HAS_EDITING);
            kept.set(FLAGS, new byte[]{(byte) (turned ? flags | HAS_NOTES : flags)});
        }
    }

    /** Whether a part tells how the picture looks: of each kind the first. */
    private static boolean isNeeded(String name, Set<String> seen) {
        return switch (name) {
            case "VP8 ", "VP8L" -> seen.add("the picture");
            case "VP8X", "ALPH", "ICCP", "ANIM" -> seen.add(name);
            default -> false;
        };
    }

    /** How long a part is that always has the same length: readers take that much of a longer one. */
    private static int lengthOf(String name) {
        return switch (name) {
            case "VP8X" -> EXTENSION_LENGTH;
            case "ANIM" -> 6; // what is behind the frames, and how often they are shown
            default -> Integer.MAX_VALUE;
        };
    }

    /** How the notes in these bytes say the picture is turned; some programs write them with their name in a JPEG. */
    private static int turning(byte[] data, int from, int until) {
        return Exif.turning(data, until - from > 6 && name(data, from).equals("Exif") ? from + 6 : from, until);
    }

    /**
     * Keeps of a frame's data, unless {@code kept} is null, its picture and what is see-through of it; returns how
     * long that is, 0 when it has no picture: one such frame, and a browser shows none.
     */
    private static int keepFrame(byte[] data, int from, int end, @Nullable KeptParts kept) {
        ByteBuffer bytes = ByteBuffer.wrap(data).order(ByteOrder.LITTLE_ENDIAN);
        int at = Math.min(end, from + FRAME_HEADER_LENGTH);
        int length = at - from;
        if (kept != null) {
            kept.keep(from, at);
        }
        Set<String> seen = new HashSet<>();
        while (at + PART_HEADER_LENGTH <= end) {
            long partLength = Integer.toUnsignedLong(bytes.getInt(at + 4));
            int filled = (int) Math.min(end, at + PART_HEADER_LENGTH + partLength + partLength % 2);
            String name = name(data, at);
            if (STILL.contains(name) ? seen.add("the picture") : name.equals("ALPH") && seen.add(name)) {
                length += filled - at;
                if (kept != null) {
                    kept.keep(at, filled);
                }
            }
            at = filled;
        }
        return seen.contains("the picture") ? length : 0;
    }

    private static String name(byte[] data, int at) {
        return new String(data, at, 4, StandardCharsets.ISO_8859_1);
    }

    /** A part of an even length. */
    private static byte[] part(String name, byte[] data) {
        return ByteBuffer.allocate(PART_HEADER_LENGTH + data.length).put(partHeader(name, data.length)).put(data)
                .array();
    }

    private static byte[] partHeader(String name, int length) {
        return ByteBuffer.allocate(PART_HEADER_LENGTH).order(ByteOrder.LITTLE_ENDIAN)
                .put(name.getBytes(StandardCharsets.ISO_8859_1)).putInt(length).array();
    }
}
