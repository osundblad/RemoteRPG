package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.util.unit.DataSize;
import org.springframework.web.server.ResponseStatusException;

import java.io.FilterOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.security.Principal;
import java.time.Duration;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Semaphore;
import java.util.function.LongSupplier;

/**
 * The downloads of several library pictures under way. Each is sent as it is written, holding one picture in memory and
 * a request thread for as long as the client takes to read it. So each caller (the user; else their browser's session,
 * else their login) has one at a time, the server a number in all, and each must go at least at a set pace and end
 * within a set time, so that someone who starts some and reads them slowly cannot keep the others' downloads waiting
 * for long. The pace and the time are looked at between writes: a write the client takes nothing of is ended by the
 * server's write timeout, which nothing else can cut short (Tomcat's blocking write ignores an interrupt). So that one
 * person cannot take every place by stalling several, only approved users download this way (LibraryController).
 */
@Component
public class LibraryDownloads {

    /** How long a download may go before its pace is looked at: its start, while the archive is begun. */
    static final Duration START = Duration.ofSeconds(15);
    /** The most bytes sent in one write, so that the pace is looked at often. */
    static final int CHUNK = 64 * 1024;

    private final Semaphore inAll;
    private final Set<String> callers = ConcurrentHashMap.newKeySet();
    private final long maxNanos;
    private final long minBytesPerSecond;
    private final LongSupplier nanos;

    @Autowired
    public LibraryDownloads(@Value("${rrpg.library.downloads-at-once:16}") int atOnce,
                            @Value("${rrpg.library.download-time:PT20M}") Duration maxTime,
                            @Value("${rrpg.library.download-pace:64KB}") DataSize minPerSecond) {
        this(atOnce, maxTime, minPerSecond, System::nanoTime);
    }

    LibraryDownloads(int atOnce, Duration maxTime, DataSize minPerSecond, LongSupplier nanos) {
        this.inAll = new Semaphore(atOnce);
        this.maxNanos = maxTime.toNanos();
        this.minBytesPerSecond = minPerSecond.toBytes();
        this.nanos = nanos;
    }

    /** What a download does once it may start, writing to {@code out}, which ends it when it goes too slowly. */
    @FunctionalInterface
    public interface Download {
        void run(Paced out) throws IOException;
    }

    /**
     * Runs the caller's download, writing to {@code out} at the pace this asks for, or refuses it (429) while the
     * caller has one under way or the server has its fill.
     */
    public void run(String caller, OutputStreamSource out, Download download) throws IOException {
        if (!callers.add(caller)) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "Your last download is still under way; wait for it to finish");
        }
        try {
            if (!inAll.tryAcquire()) {
                throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                        "Too many downloads under way; try again in a moment");
            }
            try {
                download.run(new Paced(out));
            } finally {
                inAll.release();
            }
        } finally {
            callers.remove(caller);
        }
    }

    /** Where a download is written: the response's body, taken only once something is written. */
    @FunctionalInterface
    public interface OutputStreamSource {
        OutputStream open() throws IOException;
    }

    /**
     * Who a download counts for: the browser's session, which all its campaign logins share, else the login itself.
     */
    public static String callerOf(HttpServletRequest request, Principal principal) {
        HttpSession session = request.getSession(false);
        return session != null ? "s:" + session.getId() : "p:" + principal.getName();
    }

    /**
     * A download's body: written a chunk at a time, and ended (an {@link IOException}) once it has gone longer than
     * the time allowed, or, after its start, more slowly than the pace asked for.
     */
    public final class Paced extends FilterOutputStream {

        private final OutputStreamSource source;
        private final long started = nanos.getAsLong();
        private long sent;

        private Paced(OutputStreamSource source) {
            super(null);
            this.source = source;
        }

        @Override
        public void write(int b) throws IOException {
            body().write(b);
            sent++;
            check();
        }

        @Override
        public void write(byte[] b, int off, int len) throws IOException {
            for (int at = 0; at < len; at += CHUNK) {
                int n = Math.min(CHUNK, len - at);
                body().write(b, off + at, n);
                sent += n;
                check();
            }
        }

        @Override
        public void flush() throws IOException {
            if (out != null) {
                out.flush();
            }
        }

        /** Leaves the response's body open: the servlet container ends it. */
        @Override
        public void close() throws IOException {
            flush();
        }

        private OutputStream body() throws IOException {
            if (out == null) {
                out = source.open();
            }
            return out;
        }

        private void check() throws IOException {
            long gone = nanos.getAsLong() - started;
            if (gone > maxNanos) {
                throw new IOException("The download took longer than it may");
            }
            if (gone > START.toNanos() && sent < minBytesPerSecond * (gone / 1_000_000_000L)) {
                throw new IOException("The download went more slowly than it must");
            }
        }
    }
}
