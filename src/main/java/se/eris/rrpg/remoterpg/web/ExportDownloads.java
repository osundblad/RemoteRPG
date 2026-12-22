package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import lombok.extern.slf4j.Slf4j;
import org.apache.catalina.connector.ClientAbortException;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.util.unit.DataSize;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.security.UserAccess;

import java.io.BufferedOutputStream;
import java.io.FilterOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.FileTime;
import java.time.Clock;
import java.time.Duration;
import java.util.Set;
import java.util.function.LongSupplier;
import java.util.stream.Collectors;

/**
 * The ZIP archives under way that the browser downloads as a file: a campaign, a map, a table project. Each is written
 * into a temporary file first, in its export's transaction, and sent from there once it is whole, so that a client
 * that reads slowly (or not at all) holds no database connection. So each caller (the user, signed in; else the
 * address the request comes from, or the browser's session at an address that stands for many people) has one at a
 * time, the server a few in all, each must go at a set pace and end
 * within a set time ({@link PacedDownloads}), and the files together may hold no more than a set number of bytes on the
 * server's disk: each archive may hold its share of it (the whole divided by how many may go at once), and one larger
 * is refused (507) and its file deleted, so that no one archive keeps the others from theirs. Files left behind by a
 * server stopped while it sent them, or by one that could not delete them, are deleted at the start and every hour
 * after; a folder the archives cannot be written in stops the start, rather than every export failing later.
 */
@Slf4j
@Component
public class ExportDownloads extends PacedDownloads {

    /** How the temporary files are named, so that those left behind are known. */
    static final String PREFIX = "rrpg-download-";

    private final UserAccess users;
    private final Set<String> sharedAddresses;
    private final Path folder;
    private final long maxPerArchive;
    private final Duration maxTime;
    private final Clock clock;

    @Autowired
    public ExportDownloads(@Value("${rrpg.exports.at-once:4}") int atOnce,
                           @Value("${rrpg.exports.download-time:PT1H}") Duration maxTime,
                           @Value("${rrpg.exports.download-pace:64KB}") DataSize minPerSecond,
                           @Value("${rrpg.exports.on-disk:2GB}") DataSize maxOnDisk,
                           @Value("${rrpg.join.shared-addresses:}") Set<String> sharedAddresses, UserAccess users) {
        this(atOnce, maxTime, minPerSecond, maxOnDisk, sharedAddresses, users,
                Path.of(System.getProperty("java.io.tmpdir")), System::nanoTime, Clock.systemUTC());
    }

    ExportDownloads(int atOnce, Duration maxTime, DataSize minPerSecond, DataSize maxOnDisk,
                    Set<String> sharedAddresses, UserAccess users, Path folder, LongSupplier nanos, Clock clock) {
        super(atOnce, maxTime, minPerSecond, nanos);
        this.users = users;
        this.sharedAddresses = sharedAddresses.stream().map(String::strip).filter(a -> !a.isEmpty())
                .collect(Collectors.toUnmodifiableSet());
        this.folder = folder;
        this.maxPerArchive = maxOnDisk.toBytes() / atOnce;
        this.maxTime = maxTime;
        this.clock = clock;
        deleteLeftBehind(folder, clock, maxTime);
        checkWritable(folder);
    }

    /** Stops the start when no archive can be written in the folder. */
    private static void checkWritable(Path folder) {
        try {
            Files.delete(Files.createTempFile(folder, PREFIX, ".zip"));
        } catch (IOException e) {
            throw new IllegalStateException("No archive can be written in " + folder, e);
        }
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
            try {
                try (Counted written = new Counted(new BufferedOutputStream(Files.newOutputStream(file)))) {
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
            }
        });
    }

    /**
     * Who an export counts for: the user, signed in; else the address the request comes from (the client's, behind the
     * proxy), so that more browsers, or campaign logins, at one address count as one; but at an address that stands for
     * many people ({@code rrpg.join.shared-addresses}, such as Docker Desktop's gateway, see {@link JoinThrottle}), the
     * browser's session, so that they do not wait for each other.
     */
    private String callerOf(HttpServletRequest request) {
        return users.currentUserId(request).map(id -> "u:" + id).orElseGet(() -> {
            String address = request.getRemoteAddr();
            HttpSession session = request.getSession(false);
            return sharedAddresses.contains(address) && session != null ? "s:" + session.getId() : "a:" + address;
        });
    }

    /**
     * Deletes the archives last written longer ago than the longest download and an hour: no download under way can
     * still be sending them. One that cannot be deleted (or looked at) is left, and the server goes on all the same.
     */
    @Scheduled(fixedDelayString = "PT1H", initialDelayString = "PT1H")
    void deleteLeftBehind() {
        deleteLeftBehind(folder, clock, maxTime);
    }

    private static void deleteLeftBehind(Path folder, Clock clock, Duration maxTime) {
        long before = clock.instant().minus(maxTime).minus(Duration.ofHours(1)).toEpochMilli();
        try (DirectoryStream<Path> files = Files.newDirectoryStream(folder, PREFIX + "*.zip")) {
            for (Path file : files) {
                try {
                    if (Files.getLastModifiedTime(file).compareTo(FileTime.fromMillis(before)) < 0) {
                        Files.deleteIfExists(file);
                    }
                } catch (IOException e) {
                    log.warn("An archive left behind could not be deleted: {}", e.toString());
                }
            }
        } catch (IOException e) {
            log.warn("The archives left behind could not be looked for: {}", e.toString());
        }
    }

    /** An archive's file as it is written, its bytes counted against what one archive may hold on the disk. */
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
            if (reserved + bytes > maxPerArchive) {
                throw new ResponseStatusException(HttpStatus.INSUFFICIENT_STORAGE,
                        "This archive is larger than the server sends (" + DataSize.ofBytes(maxPerArchive).toMegabytes()
                                + " MB)");
            }
            reserved += bytes;
        }
    }
}
