package se.eris.rrpg.remoterpg.store;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;

/**
 * The files of what could not be written when the server stopped ({@link DelayedWrites#stop}), in
 * {@link StoreProperties#unwrittenDir()}: the log reminds of them once a day, as somebody has to put back what is in
 * them, and they are deleted after {@link #KEPT}, as they hold what the players did.
 */
@Slf4j
@Component
class UnwrittenFiles {

    /** As long as the backups are kept at most, which is how long the terms of use say deleted data may remain. */
    static final Duration KEPT = Duration.ofDays(60);

    private static final String PREFIX = "rrpg-unwritten-";
    private static final String SUFFIX = ".json";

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

    /** Soon after the start, when somebody may be looking at the log, and then once a day. */
    @Scheduled(initialDelay = 1, fixedDelay = 24 * 60, timeUnit = TimeUnit.MINUTES)
    void look() {
        if (!Files.isDirectory(dir)) {
            return;
        }
        List<Path> waiting = new ArrayList<>();
        try (DirectoryStream<Path> files = Files.newDirectoryStream(dir, PREFIX + "*" + SUFFIX)) {
            for (Path file : files) {
                if (Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS) && !deletedAsOld(file)) {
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

    private boolean deletedAsOld(Path file) throws IOException {
        if (Files.getLastModifiedTime(file).toInstant().isAfter(clock.instant().minus(KEPT))) {
            return false;
        }
        Files.deleteIfExists(file);
        log.info("Deleted {}, {} days old", file, KEPT.toDays());
        return true;
    }
}
