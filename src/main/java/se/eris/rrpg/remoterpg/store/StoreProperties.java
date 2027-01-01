package se.eris.rrpg.remoterpg.store;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.util.unit.DataSize;

import java.nio.file.Path;
import java.time.Duration;

/**
 * How the play state is kept (see {@link CampaignStore}).
 *
 * @param flushDelay   how long what play changes (tokens, walls, objects, floors, drawings, notes, sheets, fog,
 *                     turns, fights, the game time) waits before it is written, so that many changes become one
 *                     write; zero writes them once they commit
 * @param campaignIdle how long a campaign nobody uses stays in memory once everything of it is written
 * @param unwrittenDir where what could not be written when the server stopped is saved, as JSON, to be put back at the next start
 * @param lockWait     how long a transaction that writes the play state waits for a row another transaction has locked:
 *                     a millisecond or more (the database takes zero for no limit), and less than a commit waits for the
 *                     writes under way ({@link DelayedWrites#COMMIT_WAITS_MS})
 * @param logsInMemory about how much of all campaigns' dice and fight logs waits to be written, at most, before each
 *                     campaign keeps only a little more: what comes then is not kept in the logs. From half of it on
 *                     they are written without waiting the delay
 */
@ConfigurationProperties(prefix = "rrpg.store")
public record StoreProperties(Duration flushDelay, Duration campaignIdle, Path unwrittenDir, Duration lockWait,
                              DataSize logsInMemory) {

    public StoreProperties {
        flushDelay = flushDelay == null ? Duration.ofSeconds(30) : flushDelay;
        campaignIdle = campaignIdle == null ? Duration.ofMinutes(30) : campaignIdle;
        unwrittenDir = unwrittenDir == null ? Path.of(System.getProperty("java.io.tmpdir")) : unwrittenDir;
        lockWait = lockWait == null ? Duration.ofSeconds(2) : lockWait;
        logsInMemory = logsInMemory == null ? DataSize.ofBytes(DelayedWrites.LOGS_OF_ALL) : logsInMemory;
        if (flushDelay.isNegative() || campaignIdle.isNegative()) {
            throw new IllegalArgumentException("rrpg.store durations must not be negative");
        }
        if (lockWait.compareTo(Duration.ofMillis(1)) < 0
                || lockWait.compareTo(Duration.ofMillis(DelayedWrites.COMMIT_WAITS_MS)) >= 0) {
            throw new IllegalArgumentException("rrpg.store.lock-wait must be from 1 ms to less than "
                    + DelayedWrites.COMMIT_WAITS_MS + " ms");
        }
        if (logsInMemory.toBytes() < DelayedWrites.LOGS_OF_ONE
                || logsInMemory.compareTo(DataSize.ofGigabytes(16)) > 0) {
            throw new IllegalArgumentException("rrpg.store.logs-in-memory must be from 4MB to 16GB");
        }
    }
}
