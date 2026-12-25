package se.eris.rrpg.remoterpg.service;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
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
    /** Still pictures and frames: one cut short is shown as far as it goes. */
    private static final Set<String> PICTURES = Set.of("VP8 ", "VP8L", "ALPH", "ANMF");
    /** The colors, and how the frames are repeated. */
    private static final Set<String> NEEDED = Set.of("ICCP", "ANIM");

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
        boolean extended = false;
        boolean noted = false;
        boolean turned = false;
        int at = HEADER_LENGTH;
        while (at + PART_HEADER_LENGTH <= fileEnd) {
            String name = name(data, at);
            long partLength = Integer.toUnsignedLong(bytes.getInt(at + 4));
            long end = at + PART_HEADER_LENGTH + partLength;
            long filled = end + partLength % 2;
            boolean first = at == HEADER_LENGTH;
            extended |= first && name.equals("VP8X") && partLength >= 10 && end <= fileEnd;
            if (first ? extended || PICTURES.contains(name) : PICTURES.contains(name) || NEEDED.contains(name)) {
                kept.keep(at, (int) Math.min(filled, fileEnd));
                if (end == fileEnd && filled > end) {
                    kept.add(new byte[1]);
                }
                length += filled - at;
            } else if (name.equals("EXIF") && end <= fileEnd && !noted) {
                noted = true;
                int from = at + PART_HEADER_LENGTH;
                // Some programs write the notes as in a JPEG, with their name before them
                int turning = Exif.turning(data, partLength > 6 && name(data, from).equals("Exif") ? from + 6 : from,
                        (int) end);
                if (turning != Exif.UPRIGHT) {
                    byte[] part = part(name, Exif.of(turning));
                    kept.keepAs(at, (int) end, part);
                    length += part.length;
                    turned = true;
                }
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

    private static String name(byte[] data, int at) {
        return new String(data, at, 4, StandardCharsets.ISO_8859_1);
    }

    /** A part of an even length. */
    private static byte[] part(String name, byte[] data) {
        return ByteBuffer.allocate(PART_HEADER_LENGTH + data.length).order(ByteOrder.LITTLE_ENDIAN)
                .put(name.getBytes(StandardCharsets.ISO_8859_1)).putInt(data.length).put(data).array();
    }
}
