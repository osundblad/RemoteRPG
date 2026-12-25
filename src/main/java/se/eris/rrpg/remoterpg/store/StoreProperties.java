package se.eris.rrpg.remoterpg.store;

import org.springframework.boot.context.properties.ConfigurationProperties;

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
 */
@ConfigurationProperties(prefix = "rrpg.store")
public record StoreProperties(Duration flushDelay, Duration campaignIdle, Path unwrittenDir) {

    public StoreProperties {
        flushDelay = flushDelay == null ? Duration.ofSeconds(30) : flushDelay;
        campaignIdle = campaignIdle == null ? Duration.ofMinutes(30) : campaignIdle;
        unwrittenDir = unwrittenDir == null ? Path.of(System.getProperty("java.io.tmpdir")) : unwrittenDir;
        if (flushDelay.isNegative() || campaignIdle.isNegative()) {
            throw new IllegalArgumentException("rrpg.store durations must not be negative");
        }
    }
}
