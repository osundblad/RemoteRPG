package se.eris.rrpg.remoterpg.store;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.channels.FileChannel;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.nio.file.attribute.FileTime;
import java.nio.file.attribute.PosixFileAttributeView;
import java.nio.file.attribute.PosixFilePermissions;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

/**
 * The files of what could not be written when the server stopped ({@link DelayedWrites#stop}), in
 * {@link StoreProperties#unwrittenDir()}: the next start puts back what is in them ({@link UnwrittenRestore}). Of
 * those it could not the log reminds once a day, as somebody has to look at them, and they are deleted after
 * {@link #KEPT}, as they hold what the players did.
 */
@Slf4j
@Component
class UnwrittenFiles {

    /** As long as the backups are kept at most, which is how long the terms of use say deleted data may remain. */
    static final Duration KEPT = Duration.ofDays(60);

    private static final String PREFIX = "rrpg-unwritten-";
    private static final String SUFFIX = ".json";
    /** At the end of the name of a file that is still being written, or was when the server was killed. */
    private static final String PART = ".part";
    /** At the end of the name of one with what is left of a file, until it takes its place. */
    private static final String LEFT = ".left";
    private static final Pattern NAME = Pattern.compile(PREFIX + "\\d+" + Pattern.quote(SUFFIX) + "("
            + Pattern.quote(LEFT) + ")?(" + Pattern.quote(PART) + ")?");

    /** What a file is to hold, written a piece at a time, as all of it may be more than there is memory for. */
    @FunctionalInterface
    interface Content {
        void writeTo(OutputStream out) throws IOException;
    }

    private final Path dir;
    private final Clock clock;

    @Autowired
    UnwrittenFiles(StoreProperties properties) {
        this(properties.unwrittenDir(), Clock.systemUTC());
    }

    UnwrittenFiles(Path dir, Clock clock) {
        this.dir = dir;
        this.clock = clock;
    }

    /** The file in the directory for what is unwritten at the time. */
    static Path in(Path dir, Instant at) {
        return dir.resolve(PREFIX + at.toEpochMilli() + SUFFIX);
    }

    /**
     * Writes the file, which has its name only once all of it is there: with a full disk there is none, rather than one
     * that ends in the middle. What is in it is for the game's players only, or for its GMs: no other user of the
     * machine may read it.
     */
    static void save(Path file, Content content) throws IOException {
        Files.createDirectories(file.getParent());
        Path part = file.resolveSibling(file.getFileName() + PART);
        if (Files.getFileStore(file.getParent()).supportsFileAttributeView(PosixFileAttributeView.class)) {
            Files.createFile(part, PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")));
        }
        try {
            try (OutputStream out = Files.newOutputStream(part)) {
                content.writeTo(out);
            }
            // On the disk before it has its name, also should the machine itself go down just after
            try (FileChannel written = FileChannel.open(part, StandardOpenOption.WRITE)) {
                written.force(true);
            }
            Files.move(part, file);
        } catch (IOException | RuntimeException e) {
            try {
                Files.deleteIfExists(part);
            } catch (IOException again) {
                e.addSuppressed(again);
            }
            throw e;
        }
    }

    /**
     * Those with what could not be written, not one that was never finished; the latest first. When a campaign is in
     * two, the server ran without the changes in the older one, and was played on: the later has what the players saw
     * last. None when they cannot all be looked for, as the latest might be missing.
     */
    List<Path> waiting() {
        if (!Files.isDirectory(dir)) {
            return List.of();
        }
        List<Path> waiting = new ArrayList<>();
        try (DirectoryStream<Path> files = Files.newDirectoryStream(dir, PREFIX + "*" + SUFFIX)) {
            for (Path file : files) {
                if (isOurs(file)) {
                    waiting.add(file);
                }
            }
        } catch (IOException | RuntimeException e) {
            log.error("Could not look for changes to put back in {}: none are", dir, e);
            return List.of();
        }
        waiting.sort(Comparator.comparing((Path file) -> file.getFileName().toString().length())
                .thenComparing(file -> file.getFileName().toString()).reversed());
        return waiting;
    }

    private static boolean isOurs(Path file) {
        return NAME.matcher(file.getFileName().toString()).matches()
                && Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS);
    }

    /** Writes what is left of the file in its place, as old as it was: it is deleted when it would have been. */
    void replace(Path file, Content content) throws IOException {
        putInPlaceOf(file, content);
    }

    /** The file has all of the one or all of the other, also when this fails or the server is killed meanwhile. */
    static void putInPlaceOf(Path file, Content content) throws IOException {
        FileTime saved = Files.getLastModifiedTime(file);
        Path left = file.resolveSibling(file.getFileName() + LEFT);
        // Either may be there from a start that was killed
        Files.deleteIfExists(left);
        Files.deleteIfExists(left.resolveSibling(left.getFileName() + PART));
        save(left, content);
        Files.setLastModifiedTime(left, saved);
        Files.move(left, file, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
    }

    /** Soon after the start, when somebody may be looking at the log, and then once a day. */
    @Scheduled(initialDelay = 1, fixedDelay = 24 * 60, timeUnit = TimeUnit.MINUTES)
    void look() {
        if (!Files.isDirectory(dir)) {
            return; // made when there is something to save
        }
        if (!Files.isWritable(dir)) {
            log.error("{} cannot be written in: what is not in the database when the server stops would be lost", dir);
        }
        List<Path> waiting = new ArrayList<>();
        try (DirectoryStream<Path> files = Files.newDirectoryStream(dir, PREFIX + "*")) {
            for (Path file : files) {
                if (isOurs(file) && !deletedAsOld(file)) {
                    waiting.add(file.getFileName());
                }
            }
        } catch (IOException | RuntimeException e) {
            log.warn("Could not look for changes that were not written in {}", dir, e);
        }
        if (!waiting.isEmpty()) {
            log.warn("Changes that could not be written when the server stopped are in {}, for {} days: {}", dir,
                    KEPT.toDays(), waiting);
        }
    }

    /** One that cannot be deleted is still reminded of, and does not keep the others from being looked at. */
    private boolean deletedAsOld(Path file) {
        try {
            if (Files.getLastModifiedTime(file).toInstant().isAfter(clock.instant().minus(KEPT))) {
                return false;
            }
            Files.deleteIfExists(file);
            log.warn("Deleted {} with changes that were never written, as it was {} days old", file, KEPT.toDays());
            return true;
        } catch (IOException | RuntimeException e) {
            log.warn("Could not delete {}, though it may be more than {} days old", file, KEPT.toDays(), e);
            return false;
        }
    }
}
