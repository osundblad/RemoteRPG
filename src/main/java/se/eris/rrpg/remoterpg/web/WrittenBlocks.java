package se.eris.rrpg.remoterpg.web;

import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.function.LongConsumer;

/**
 * What is written, kept in blocks and read from them, so that it is never copied whole into one array. Before each new
 * block it tells how many bytes there are with that one, and whoever is told may refuse it by throwing.
 */
final class WrittenBlocks extends OutputStream {

    static final int BLOCK = 64 * 1024;

    private final LongConsumer grows;
    private final List<byte[]> blocks = new ArrayList<>();
    /** How many bytes of the last block are written; a full one when there is none. */
    private int inLast = BLOCK;

    WrittenBlocks(LongConsumer grows) {
        this.grows = grows;
    }

    @Override
    public void write(int b) {
        write(new byte[]{(byte) b}, 0, 1);
    }

    @Override
    public void write(byte[] bytes, int off, int len) {
        Objects.checkFromIndexSize(off, len, bytes.length);
        for (int from = off, left = len; left > 0; ) {
            if (inLast == BLOCK) {
                grows.accept((blocks.size() + 1L) * BLOCK);
                blocks.add(new byte[BLOCK]);
                inLast = 0;
            }
            int now = Math.min(left, BLOCK - inLast);
            System.arraycopy(bytes, from, blocks.getLast(), inLast, now);
            inLast += now;
            from += now;
            left -= now;
        }
    }

    /** How many bytes are written. */
    long size() {
        return (blocks.size() - 1L) * BLOCK + inLast;
    }

    /** Reads what is written, from the start. */
    InputStream read() {
        return new InputStream() {

            private long at;

            @Override
            public int read() {
                byte[] one = new byte[1];
                return read(one, 0, 1) == -1 ? -1 : one[0] & 0xff;
            }

            @Override
            public int read(byte[] into, int off, int len) {
                Objects.checkFromIndexSize(off, len, into.length);
                if (len == 0) {
                    return 0;
                }
                long left = size() - at;
                if (left == 0) {
                    return -1;
                }
                int inBlock = (int) (at % BLOCK);
                int now = (int) Math.min(left, Math.min(len, BLOCK - inBlock));
                System.arraycopy(blocks.get((int) (at / BLOCK)), inBlock, into, off, now);
                at += now;
                return now;
            }
        };
    }
}
