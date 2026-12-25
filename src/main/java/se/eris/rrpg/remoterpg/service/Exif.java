package se.eris.rrpg.remoterpg.service;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;

/**
 * What a camera notes in a picture's file: when and where it was taken, with what, a small copy, and how the picture is
 * to be turned. Only the last says how it looks. The notes are a list of entries of twelve bytes each: what it is, the
 * kind of number, how many, and the number.
 */
final class Exif {

    /** As the picture lies, which is how one without the note is shown. */
    static final int UPRIGHT = 1;
    private static final int TURNING = 0x0112;
    private static final int TWO_BYTES = 3;
    private static final int ENTRY_LENGTH = 12;

    private Exif() {
    }

    /** How the notes in these bytes say the picture is turned, from 1 to 8; {@link #UPRIGHT} when they do not. */
    static int turning(byte[] data, int from, int until) {
        if (until - from < 8) {
            return UPRIGHT;
        }
        ByteBuffer notes = ByteBuffer.wrap(data, from, until - from).slice();
        String start = new String(data, from, 4, StandardCharsets.ISO_8859_1);
        if (start.equals("II*\0")) {
            notes.order(ByteOrder.LITTLE_ENDIAN);
        } else if (!start.equals("MM\0*")) {
            return UPRIGHT;
        }
        long list = Integer.toUnsignedLong(notes.getInt(4));
        if (list + 2 > notes.limit()) {
            return UPRIGHT;
        }
        int entries = Short.toUnsignedInt(notes.getShort((int) list));
        int at = (int) list + 2;
        for (int i = 0; i < entries && at + ENTRY_LENGTH <= notes.limit(); i++, at += ENTRY_LENGTH) {
            if (notes.getShort(at) == TURNING && notes.getShort(at + 2) == TWO_BYTES && notes.getInt(at + 4) == 1) {
                int turning = Short.toUnsignedInt(notes.getShort(at + 8));
                return turning <= 8 ? Math.max(turning, UPRIGHT) : UPRIGHT;
            }
        }
        return UPRIGHT;
    }

    /** Notes that say only how the picture is turned. */
    static byte[] of(int turning) {
        return ByteBuffer.allocate(26).put("MM\0*".getBytes(StandardCharsets.ISO_8859_1)).putInt(8)
                .putShort((short) 1).putShort((short) TURNING).putShort((short) TWO_BYTES).putInt(1)
                .putShort((short) turning).putShort((short) 0).putInt(0).array();
    }
}
