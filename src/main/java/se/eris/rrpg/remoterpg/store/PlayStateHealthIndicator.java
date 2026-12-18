package se.eris.rrpg.remoterpg.store;

import org.jspecify.annotations.NonNull;
import org.springframework.boot.health.contributor.Health;
import org.springframework.boot.health.contributor.HealthIndicator;
import org.springframework.stereotype.Component;

/**
 * The {@code playState} health: down while some campaign's changes keep failing to be written (see
 * {@link DelayedWrites}), as they are only in memory then and a crash would lose them. Docker's health check asks
 * another address, so this restarts nothing.
 */
@Component
class PlayStateHealthIndicator implements HealthIndicator {

    /** Failures in a row after which a campaign counts as failing, rather than as having had a hiccup. */
    static final int FAILING = 3;

    private final DelayedWrites delayed;

    PlayStateHealthIndicator(DelayedWrites delayed) {
        this.delayed = delayed;
    }

    @Override
    public @NonNull Health health() {
        int failing = delayed.failing(FAILING);
        return (failing == 0 ? Health.up() : Health.down())
                .withDetail("unwritten", delayed.unwritten())
                .withDetail("failingCampaigns", failing)
                .build();
    }
}
