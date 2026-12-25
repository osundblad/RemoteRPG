package se.eris.rrpg.remoterpg.service;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Set;
import java.util.zip.CRC32;

/** The parts of a PNG file, each its length, a name of four letters, its data and a checksum. */
final class PngParts {

    private static final int SIGNATURE_LENGTH = 8;
    /** What a part has besides its data. */
    private static final int PART_LENGTH = 12;
    /**
     * The parts that tell how the picture looks: its size, its data, what is see-through, its colors, and the frames
     * of an animated one.
     */
    private static final Set<String> NEEDED = Set.of("IHDR", "PLTE", "IDAT", "tRNS", "gAMA", "cHRM", "sRGB", "iCCP",
            "sBIT", "cICP", "mDCV", "mDCv", "cLLI", "cLLi", "acTL", "fcTL", "fdAT");

    private PngParts() {
    }

    static boolean isPng(byte[] data) {
        return data.length >= SIGNATURE_LENGTH && ByteBuffer.wrap(data).getLong() == 0x89504e470d0a1a0aL;
    }

    /**
     * The PNG with only what tells how it looks, up to its end: without texts, times and notes, but for how it is
     * turned. One that ends early or goes on with something else is cut there, as is one with a part that every reader
     * has to know and that PNG does not have.
     */
    static byte[] pictureOnly(byte[] data) {
        return KeptParts.of(data, kept -> keepPicture(data, kept));
    }

    private static void keepPicture(byte[] data, KeptParts kept) {
        if (!keepUntilEnd(data, kept)) {
            kept.add(part("IEND", new byte[0])); // a browser draws the last row only when something follows the data
        }
    }

    /** Keeps the parts until the file ends or is cut; false when its data is whole then and has no end after it. */
    private static boolean keepUntilEnd(byte[] data, KeptParts kept) {
        ByteBuffer bytes = ByteBuffer.wrap(data);
        kept.keep(0, SIGNATURE_LENGTH);
        boolean noted = false;
        boolean open = false;
        int at = SIGNATURE_LENGTH;
        while (at + PART_LENGTH <= data.length) {
            String name = new String(data, at + 4, 4, StandardCharsets.ISO_8859_1);
            long end = at + PART_LENGTH + Integer.toUnsignedLong(bytes.getInt(at));
            if (!name.chars().allMatch(PngParts::isLetter)) {
                break;
            }
            if (end > data.length) {
                if (name.equals("IDAT") || name.equals("fdAT")) {
                    kept.keep(at, data.length); // a picture cut short: what there is of it is shown
                    return true;
                }
                break;
            }
            if (name.equals("eXIf")) {
                int turning = noted ? Exif.UPRIGHT : Exif.turning(data, at + 8, (int) end - 4);
                kept.keepAs(at, (int) end, turning == Exif.UPRIGHT ? new byte[0] : part(name, Exif.of(turning)));
                noted = true;
            } else if (name.equals("IEND")) {
                kept.keepAs(at, (int) end, part(name, new byte[0]));
                return true;
            } else if (NEEDED.contains(name)) {
                kept.keep(at, (int) end);
                open |= name.equals("IDAT") || name.equals("fdAT");
            } else if (Character.isUpperCase(name.charAt(0))) {
                break; // one that a reader has to know, or cannot read what follows
            }
            at = (int) end;
        }
        return !open;
    }

    private static boolean isLetter(int c) {
        return c >= 'A' && c <= 'Z' || c >= 'a' && c <= 'z';
    }

    private static byte[] part(String name, byte[] data) {
        ByteBuffer part = ByteBuffer.allocate(data.length + PART_LENGTH).putInt(data.length)
                .put(name.getBytes(StandardCharsets.ISO_8859_1)).put(data);
        CRC32 checksum = new CRC32();
        checksum.update(part.array(), 4, data.length + 4);
        return part.putInt((int) checksum.getValue()).array();
    }
}
