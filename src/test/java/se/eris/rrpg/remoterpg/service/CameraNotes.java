package se.eris.rrpg.remoterpg.service;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;

/** Notes as a camera writes them: its name, when the picture was taken, and how it is turned. */
final class CameraNotes {

    /** What no picture kept may say. */
    static final String SECRET = "Secret camera";

    private CameraNotes() {
    }

    static byte[] turned(int turning, ByteOrder order) {
        ByteBuffer notes = ByteBuffer.allocate(80).order(order);
        notes.put((order == ByteOrder.LITTLE_ENDIAN ? "II" : "MM").getBytes(StandardCharsets.US_ASCII));
        notes.putShort((short) 42).putInt(8).putShort((short) 3);
        notes.putShort((short) 0x0110).putShort((short) 2).putInt(SECRET.length() + 1).putInt(50);
        notes.putShort((short) 0x0112).putShort((short) 3).putInt(1).putShort((short) turning).putShort((short) 0);
        notes.putShort((short) 0x8825).putShort((short) 4).putInt(1).putInt(70);
        notes.putInt(0).put(SECRET.getBytes(StandardCharsets.US_ASCII));
        return notes.array();
    }

    static byte[] turned(int turning) {
        return turned(turning, ByteOrder.LITTLE_ENDIAN);
    }
}
