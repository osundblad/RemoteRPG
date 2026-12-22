package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import lombok.extern.slf4j.Slf4j;
import org.apache.catalina.connector.ClientAbortException;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.util.unit.DataSize;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.security.UserAccess;

import java.io.BufferedOutputStream;
import java.io.FilterOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.io.UncheckedIOException;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.FileTime;
import java.time.Clock;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.LongSupplier;

/**
 * The ZIP archives under way that the browser downloads as a file: a campaign, a map, a table project. Each is written
 * into a temporary file first, in its export's transaction, and sent from there once it is whole, so that a client
 * that reads slowly (or not at all) holds no database connection. So each caller (the user; else their browser's
 * session) has one at a time, the server a few in all, each must go at a set pace and end within a set time
 * ({@link PacedDownloads}), and the files together may hold no more than a set number of bytes on the server's disk:
 * an export that would pass it is refused (503) and its file deleted. Files left behind by a server stopped while it
 * sent them are deleted at the next start.
 */
@Slf4j
@Component
public class ExportDownloads extends PacedDownloads {

    /** How the temporary files are named, so that those left behind are known. */
    static final String PREFIX = "rrpg-download-";

    private final UserAccess users;
    private final Path folder;
    private final long maxOnDisk;
    private final AtomicLong onDisk = new AtomicLong();

    @Autowired
    public ExportDownloads(@Value("${rrpg.exports.at-once:4}") int atOnce,
                           @Value("${rrpg.exports.download-time:PT1H}") Duration maxTime,
                           @Value("${rrpg.exports.download-pace:64KB}") DataSize minPerSecond,
                           @Value("${rrpg.exports.on-disk:2GB}") DataSize maxOnDisk, UserAccess users) {
        this(atOnce, maxTime, minPerSecond, maxOnDisk, users, Path.of(System.getProperty("java.io.tmpdir")),
                System::nanoTime, Clock.systemUTC());
    }

    ExportDownloads(int atOnce, Duration maxTime, DataSize minPerSecond, DataSize maxOnDisk, UserAccess users,
                    Path folder, LongSupplier nanos, Clock clock) {
        super(atOnce, maxTime, minPerSecond, nanos);
        this.users = users;
        this.folder = folder;
        this.maxOnDisk = maxOnDisk.toBytes();
        deleteLeftBehind(clock.instant().minus(maxTime).minus(Duration.ofHours(1)).toEpochMilli());
    }

    /** What writes an archive: a service's export, in a transaction of its own that ends when it returns. */
    @FunctionalInterface
    public interface Archive {
        void writeTo(OutputStream out) throws IOException;
    }

    /**
     * Sends the archive as a file saved as {@code fileName} (see {@link ZipDownloads#attach}), with its size first, or
     * refuses it (429) while the caller has one under way or the server has its fill. Nothing is sent when writing it
     * fails, so a refusal (a {@code ResponseStatusException}) is answered as any other; one that stops part-way is cut
     * off, short of the size it gave, so that the browser sees it fail.
     */
    public void send(HttpServletRequest request, HttpServletResponse response, String fileName, Archive archive)
            throws IOException {
        run(callerOf(request), response::getOutputStream, out -> {
            Path file = Files.createTempFile(folder, PREFIX, ".zip");
            Counted counted = null;
            try {
                try (Counted written = new Counted(new BufferedOutputStream(Files.newOutputStream(file)))) {
                    counted = written;
                    archive.writeTo(written);
                }
                ZipDownloads.attach(response, fileName);
                response.setContentLengthLong(Files.size(file));
                try {
                    Files.copy(file, out);
                } catch (IOException e) {
                    log.info("A download of an archive stopped part-way: {}", e.getMessage());
                    throw new ClientAbortException(e);
                }
            } finally {
                Files.deleteIfExists(file);
                if (counted != null) {
                    onDisk.addAndGet(-counted.reserved);
                }
            }
        });
    }

    /** How many bytes the archives under way hold on the server's disk. */
    long onDisk() {
        return onDisk.get();
    }

    /** Who an export counts for: the user, signed in; else the browser's session, else its address. */
    private String callerOf(HttpServletRequest request) {
        return users.currentUserId(request).map(id -> "u:" + id).orElseGet(() -> {
            HttpSession session = request.getSession(false);
            return session != null ? "s:" + session.getId() : "a:" + request.getRemoteAddr();
        });
    }

    /** Deletes the archives last written before {@code before}: no download under way can still be sending them. */
    private void deleteLeftBehind(long before) {
        try (DirectoryStream<Path> files = Files.newDirectoryStream(folder, PREFIX + "*.zip")) {
            for (Path file : files) {
                if (Files.getLastModifiedTime(file).compareTo(FileTime.fromMillis(before)) < 0) {
                    Files.deleteIfExists(file);
                }
            }
        } catch (IOException e) {
            throw new UncheckedIOException("The archives left behind could not be deleted", e);
        }
    }

    /** An archive's file as it is written, its bytes counted against what all may hold on the disk. */
    private final class Counted extends FilterOutputStream {

        private long reserved;

        private Counted(OutputStream out) {
            super(out);
        }

        @Override
        public void write(int b) throws IOException {
            reserve(1);
            out.write(b);
        }

        @Override
        public void write(byte[] b, int off, int len) throws IOException {
            reserve(len);
            out.write(b, off, len);
        }

        private void reserve(long bytes) {
            if (onDisk.addAndGet(bytes) > maxOnDisk) {
                onDisk.addAndGet(-bytes);
                throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                        "Too many downloads under way; try again in a moment");
            }
            reserved += bytes;
        }
    }
}
