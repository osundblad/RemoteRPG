package se.eris.rrpg.remoterpg.store;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.nio.file.Path;
import java.time.Duration;

/**
 * How the play state is kept (see {@link CampaignStore}).
 *
 * @param flushDelay   how long changes of tokens, walls, objects, floors, drawings, notes, sheets and fog wait before
 *                     they are written, so that many become one write; zero writes them once they commit
 * @param campaignIdle how long a campaign nobody uses stays in memory once everything of it is written
 * @param unwrittenDir where what could not be written when the server stopped is saved, as JSON, to be put back by hand
 */
@ConfigurationProperties(prefix = "rrpg.store")
public record StoreProperties(Duration flushDelay, Duration campaignIdle, Path unwrittenDir) {

    public StoreProperties {
        flushDelay = flushDelay == null ? Duration.ofSeconds(5) : flushDelay;
        campaignIdle = campaignIdle == null ? Duration.ofMinutes(30) : campaignIdle;
        unwrittenDir = unwrittenDir == null ? Path.of(System.getProperty("java.io.tmpdir")) : unwrittenDir;
        if (flushDelay.isNegative() || campaignIdle.isNegative()) {
            throw new IllegalArgumentException("rrpg.store durations must not be negative");
        }
    }
}
