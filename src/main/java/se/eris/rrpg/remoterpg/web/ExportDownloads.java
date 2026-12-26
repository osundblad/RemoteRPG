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
import se.eris.rrpg.remoterpg.security.LetIn;
import se.eris.rrpg.remoterpg.security.UserAccess;

import java.io.BufferedOutputStream;
import java.io.FilterOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.FileTime;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.Semaphore;
import java.util.function.LongSupplier;
import java.util.stream.Collectors;

/**
 * The ZIP archives under way that the browser downloads as a file: a campaign, a map, a table project. Each is written
 * into a temporary file first, in its export's transaction, and sent from there once it is whole, so that a client
 * that reads slowly (or not at all) holds no database connection. So each caller (the user, signed in; else the
 * address the request comes from, an IPv6 one's /48 as a whole, or the browser's session at an address that stands for
 * many people) has one at a time, the server a few in all, of which the browsers at such addresses share half, each
 * must go at a set pace and end within a set time ({@link PacedDownloads}), and the files together may hold no more
 * than a set number of bytes on the server's disk: each archive may hold its share of it (the whole divided by how many
 * may go at once), and one larger is refused (507) and its file deleted, so that no one archive keeps the others from
 * theirs. While it is sent the request must still count as it was let in ({@link LetIn}, its sign-in and campaign
 * login): a download outlives no block, sign-out or role taken away. The half for shared addresses leaves the others
 * a place only when at least two may go at once ({@code rrpg.exports.at-once}). Each file is named after the server
 * process that writes it, and those of a process that has ended (a server stopped while it sent them), or too old for
 * any download to be sending them, are deleted at the start and every hour after; a folder the archives cannot be
 * written in stops the start, rather than every export failing later.
 */
@Slf4j
@Component
public class ExportDownloads extends PacedDownloads {

    /** How the temporary files are named, so that those left behind are known. */
    static final String PREFIX = "rrpg-download-";
    /** How many bytes are sent between two looks at whether the request still counts as it was let in. */
    static final int LET_IN_EVERY = 1024 * 1024;
    /** The caller an address the server cannot tell is counted as. */
    private static final String NO_ADDRESS = "a:unknown";

    private final UserAccess users;
    private final LetIn letIn;
    private final Set<String> sharedAddresses;
    private final Semaphore atSharedAddresses;
    private final Path folder;
    private final String process;
    private final long maxPerArchive;
    private final Duration maxTime;
    private final Clock clock;

    @Autowired
    public ExportDownloads(@Value("${rrpg.exports.at-once:4}") int atOnce,
                           @Value("${rrpg.exports.download-time:PT1H}") Duration maxTime,
                           @Value("${rrpg.exports.download-pace:64KB}") DataSize minPerSecond,
                           @Value("${rrpg.exports.on-disk:2GB}") DataSize maxOnDisk,
                           @Value("${rrpg.join.shared-addresses:}") Set<String> sharedAddresses, UserAccess users,
                           LetIn letIn) {
        this(atOnce, maxTime, minPerSecond, maxOnDisk, sharedAddresses, users, letIn,
                Path.of(System.getProperty("java.io.tmpdir")), System::nanoTime, Clock.systemUTC());
    }

    ExportDownloads(int atOnce, Duration maxTime, DataSize minPerSecond, DataSize maxOnDisk,
                    Set<String> sharedAddresses, UserAccess users, LetIn letIn, Path folder, LongSupplier nanos,
                    Clock clock) {
        super(atOnce, maxTime, minPerSecond, nanos);
        this.users = users;
        this.letIn = letIn;
        this.sharedAddresses = sharedAddresses.stream().map(String::strip).filter(a -> !a.isEmpty())
                .collect(Collectors.toUnmodifiableSet());
        this.atSharedAddresses = new Semaphore(Math.max(1, atOnce / 2));
        this.folder = folder;
        this.process = processOf(ProcessHandle.current());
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
     * fails, or when the request no longer counts as it was let in once it is written (401), so a refusal (a
     * {@code ResponseStatusException}) is answered as any other; one that stops part-way (the client gone, too slow, or
     * the request no longer counting) is cut off, short of the size it gave, so that the browser sees it fail.
     */
    public void send(HttpServletRequest request, HttpServletResponse response, String fileName, Archive archive)
            throws IOException {
        send(request, response, fileName, archive, () -> {
        });
    }

    /**
     * As {@link #send(HttpServletRequest, HttpServletResponse, String, Archive)}, with {@code stillMay} asked again
     * whenever the request is (once the archive is written, and as it is sent): it throws when the caller may no
     * longer have the archive (a campaign handed to another owner, a table project made private), which refuses it
     * before its first byte and cuts it off after. LetIn sees the sign-in and the campaign login alone, not those
     * rights.
     */
    public void send(HttpServletRequest request, HttpServletResponse response, String fileName, Archive archive,
                     Runnable stillMay) throws IOException {
        String caller = callerOf(request);
        boolean shared = caller.startsWith("s:");
        if (shared && !atSharedAddresses.tryAcquire()) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "Too many downloads under way; try again in a moment");
        }
        try {
            run(caller, response::getOutputStream, out -> {
                Path file = Files.createTempFile(folder, PREFIX + process + "-", ".zip");
                try {
                    try (Counted written = new Counted(new BufferedOutputStream(Files.newOutputStream(file)))) {
                        archive.writeTo(written);
                    }
                    letIn.require(request);
                    stillMay.run();
                    ZipDownloads.attach(response, fileName);
                    response.setContentLengthLong(Files.size(file));
                    try {
                        copy(file, out, request, stillMay);
                    } catch (IOException | RuntimeException e) {
                        // Once the answer has begun a stop can only cut it off, short of the size it gave, as a client
                        // gone (in one line of the log): the browser sees the download fail
                        if (!response.isCommitted()) {
                            throw e;
                        }
                        log.info("A download of an archive stopped part-way: {}", e.toString());
                        // Not with its cause: a refusal would be answered as one, into the archive
                        throw new ClientAbortException(e.getMessage());
                    }
                } finally {
                    Files.deleteIfExists(file);
                }
            });
        } finally {
            if (shared) {
                atSharedAddresses.release();
            }
        }
    }

    /** Sends the file, looking every {@link #LET_IN_EVERY} bytes whether the request still counts as it was let in. */
    private void copy(Path file, OutputStream out, HttpServletRequest request, Runnable stillMay)
            throws IOException {
        try (InputStream in = Files.newInputStream(file)) {
            byte[] buffer = new byte[CHUNK];
            long sinceLook = 0;
            for (int n = in.read(buffer); n != -1; n = in.read(buffer)) {
                if (sinceLook >= LET_IN_EVERY) {
                    if (!letIn.stillHolds(request)) {
                        throw new IOException("The request no longer counts as it was let in");
                    }
                    stillMay.run();
                    sinceLook = 0;
                }
                out.write(buffer, 0, n);
                sinceLook += n;
            }
        }
    }

    /**
     * Who an export counts for: the user, signed in; else the address the request comes from (the client's, behind the
     * proxy), so that more browsers, or campaign logins, at one address count as one; but at an address that stands for
     * many people ({@code rrpg.join.shared-addresses}, such as Docker Desktop's gateway, see {@link JoinThrottle}), the
     * browser's session, so that they do not wait for each other (those share half the places, see {@link #send}).
     */
    private String callerOf(HttpServletRequest request) {
        return users.currentUserId(request).map(id -> "u:" + id).orElseGet(() -> {
            String address = request.getRemoteAddr();
            if (address == null) {
                return NO_ADDRESS;
            }
            HttpSession session = request.getSession(false);
            return sharedAddresses.contains(address) && session != null ? "s:" + session.getId() : addressOf(address);
        });
    }

    /**
     * The caller an address counts as: an IPv6 address by its /48, the most one client is given as a whole (a home
     * line's /56, a tunnel's /48) and could otherwise take as many addresses as it likes from, so that those on one
     * large network count as one, as those behind one IPv4 address do; an IPv4 one as it is, however written (an
     * IPv4-mapped IPv6 address too); anything else as it is.
     */
    static String addressOf(String address) {
        try {
            InetAddress parsed = InetAddress.ofLiteral(address);
            return parsed instanceof Inet6Address v6 ? "a:" + HexFormat.of().formatHex(v6.getAddress(), 0, 6) + "::/48"
                    : "a:" + parsed.getHostAddress();
        } catch (IllegalArgumentException e) {
            // Not an address written as numbers: counted as it is
            return "a:" + address;
        }
    }

    /**
     * A server process as the names of its archives give it: its id and when it started, so that a process started
     * later with the same id (a container started again) is told apart; just its id when its start cannot be told. On
     * Linux the start is the clock ticks from the boot to it ({@code /proc/<id>/stat}), which a step of the clock does
     * not change, where the JDK's start time is worked out from the boot time, which it does (a running server's
     * archives would then read as left behind); elsewhere the start time to the millisecond.
     */
    static String processOf(ProcessHandle process) {
        Optional<Long> start;
        try {
            start = Optional.of(ticksAtStart(Files.readString(Path.of("/proc", Long.toString(process.pid()), "stat"))));
        } catch (IOException | RuntimeException noProcFiles) {
            start = process.info().startInstant().map(Instant::toEpochMilli);
        }
        return process.pid() + start.map(at -> "-" + at).orElse("");
    }

    /**
     * The start of a process in clock ticks from the boot, from its {@code /proc/<id>/stat} line: the 22nd field,
     * counted after the name in brackets, which may hold spaces and brackets of its own.
     */
    static long ticksAtStart(String stat) {
        String[] fields = stat.substring(stat.lastIndexOf(')') + 2).split(" ");
        // The fields after the name start with the third, the state
        return Long.parseLong(fields[22 - 3]);
    }

    /**
     * Whether the archive was written by a server process that has ended: its name gives a process id and a start, and
     * no process with that id runs, or the one that runs started at another time. False for a name that gives no start
     * (written before archives were named after their process, or where no start could be told).
     */
    static boolean writerEnded(String name) {
        String[] parts = name.substring(PREFIX.length()).split("-", 3);
        if (parts.length < 3 || !parts[0].matches("\\d{1,18}") || !parts[1].matches("\\d{1,18}")) {
            return false;
        }
        String writer = parts[0] + "-" + parts[1];
        return ProcessHandle.of(Long.parseLong(parts[0])).map(ExportDownloads::processOf)
                .map(running -> !running.equals(writer)).orElse(true);
    }

    /**
     * Deletes the archives of a server process that has ended, and those last written longer ago than the longest
     * download and an hour: no download under way can still be sending them. At the start and every hour after. One
     * that cannot be deleted (or looked at) is left, and the server goes on all the same.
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
                    if (writerEnded(file.getFileName().toString())
                            || Files.getLastModifiedTime(file).compareTo(FileTime.fromMillis(before)) < 0) {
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
