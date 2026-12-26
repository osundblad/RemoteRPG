package se.eris.rrpg.remoterpg.web;

import lombok.extern.slf4j.Slf4j;
import org.apache.catalina.connector.ClientAbortException;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.io.InputStream;
import java.util.Objects;

/**
 * A stored picture's bytes for a response's body, a piece at a time: the next piece is read once the last one has been
 * sent, so a request holds one piece of its picture. The first piece is read at once, so a picture that is gone is not
 * found rather than an answer that breaks off.
 */
@Slf4j
final class PictureStream extends InputStream {

    /** How many bytes are read at a time: most tokens whole, and a map of 10 MB in 40 reads. */
    static final int PIECE = 256 * 1024;

    /** What reads the bytes after the first {@code from}, at most {@code length} of them; null when they are gone. */
    @FunctionalInterface
    interface Pieces {
        byte @Nullable [] read(int from, int length);

        /** No more is read: the answer is sent, or its client has gone. */
        default void close() {
        }
    }

    private static final byte[] NONE = new byte[0];

    private final int size;
    private final Pieces pieces;
    private byte[] piece = NONE;
    /** How much of {@link #piece} is sent. */
    private int at;
    /** How many bytes the pieces read so far are. */
    private int read;

    PictureStream(int size, Pieces pieces) {
        this.size = size;
        this.pieces = pieces;
        if (size > 0 && !next()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Image not found");
        }
    }

    @Override
    public void close() {
        pieces.close();
    }

    /** How many bytes the picture is. */
    int size() {
        return size;
    }

    @Override
    public int read() throws IOException {
        byte[] one = new byte[1];
        return read(one, 0, 1) == -1 ? -1 : one[0] & 0xff;
    }

    @Override
    public int read(byte[] b, int off, int len) throws IOException {
        Objects.checkFromIndexSize(off, len, b.length);
        if (len == 0) {
            return 0;
        }
        if (at == piece.length) {
            if (read == size) {
                piece = NONE;
                at = 0;
                return -1;
            }
            advance();
        }
        int n = Math.min(len, piece.length - at);
        System.arraycopy(piece, at, b, off, n);
        at += n;
        return n;
    }

    /**
     * Reads the next piece of an answer that has begun. It can only be cut off when that fails, short of the size it
     * gave, as when the client has gone: the browser sees the picture fail rather than take it for the whole.
     */
    private void advance() throws IOException {
        try {
            if (next()) {
                return;
            }
        } catch (RuntimeException e) {
            log.info("Sending a picture stopped part-way: {}", e.toString());
            // Not with its cause: a refusal would be answered as one, into the picture
            throw new ClientAbortException(e.getMessage());
        }
        log.info("Sending a picture stopped part-way: it was deleted");
        throw new ClientAbortException("The picture was deleted while it was sent");
    }

    /** Reads the next piece, letting go of the last one first; false when its bytes are gone. */
    private boolean next() {
        piece = NONE;
        at = 0;
        byte[] next = pieces.read(read, Math.min(PIECE, size - read));
        if (next == null || next.length == 0) {
            return false;
        }
        piece = next;
        read += next.length;
        return true;
    }
}
