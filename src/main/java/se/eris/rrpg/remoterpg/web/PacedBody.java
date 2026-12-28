package se.eris.rrpg.remoterpg.web;

import org.apache.catalina.connector.ClientAbortException;

import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.time.Duration;
import java.util.function.LongSupplier;

/**
 * A picture's bytes, or those of a large answer ({@link LargeAnswers}), for a response's body that must go at least at
 * a set pace once a while has gone. A client that reads very slowly, a little now and then so that the server's writes
 * never time out, would otherwise keep its piece of the picture ({@link PictureStream}), its small copy or the answer
 * in memory for as long as it liked; one that falls behind is cut off, as one that has gone is. The next bytes are asked
 * for once the last ones are sent, so this is where the time they took is seen.
 */
final class PacedBody extends FilterInputStream {

    private final long minPerSecond;
    private final long startNanos;
    private final LongSupplier nanos;
    /** When the first bytes were asked for, by {@link #nanos}; set then. */
    private long started;
    private boolean begun;
    private long sent;

    PacedBody(InputStream body, long minPerSecond, Duration start, LongSupplier nanos) {
        super(body);
        this.minPerSecond = minPerSecond;
        this.startNanos = start.toNanos();
        this.nanos = nanos;
    }

    @Override
    public int read() throws IOException {
        check();
        int b = super.read();
        if (b != -1) {
            sent++;
        }
        return b;
    }

    @Override
    public int read(byte[] b, int off, int len) throws IOException {
        check();
        int n = super.read(b, off, len);
        if (n > 0) {
            sent += n;
        }
        return n;
    }

    /** Sent through {@link #read(byte[], int, int)}, so that the pace is looked at between the writes. */
    @Override
    public long transferTo(OutputStream out) throws IOException {
        byte[] buffer = new byte[8192];
        long total = 0;
        for (int n = read(buffer, 0, buffer.length); n != -1; n = read(buffer, 0, buffer.length)) {
            out.write(buffer, 0, n);
            total += n;
        }
        return total;
    }

    private void check() throws IOException {
        long now = nanos.getAsLong();
        if (!begun) {
            begun = true;
            started = now;
            return;
        }
        long gone = now - started;
        if (gone > startNanos && sent < minPerSecond * (gone / 1_000_000_000L)) {
            throw new ClientAbortException("The answer went more slowly than it must");
        }
    }
}
