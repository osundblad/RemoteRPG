package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;

/** Misses are counted per key within a window of time. */
class MissLimitTests {

    private final AtomicLong now = new AtomicLong(1_000_000);
    private final MissLimit limit = new MissLimit(3, Duration.ofMinutes(10), now::get);
    private final UUID campaign = UUID.randomUUID();

    @Test
    void isExhaustedAfterTheLimit_untilTheOldestMissLeavesTheWindow() {
        limit.miss(campaign);
        now.addAndGet(Duration.ofMinutes(5).toMillis());
        limit.miss(campaign);
        assertThat(limit.exhausted(campaign)).isFalse();
        limit.miss(campaign);
        assertThat(limit.exhausted(campaign)).isTrue();
        assertThat(limit.exhausted(UUID.randomUUID())).as("another campaign").isFalse();

        now.addAndGet(Duration.ofMinutes(5).toMillis()); // the first miss is ten minutes old
        assertThat(limit.exhausted(campaign)).isFalse();
    }
}
