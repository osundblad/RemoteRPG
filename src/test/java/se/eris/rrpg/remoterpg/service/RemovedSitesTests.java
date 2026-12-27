package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** How long the ids of removed sites are kept, and how many. */
class RemovedSitesTests {

    private static final Instant START = Instant.parse("2026-12-27T10:00:00Z");

    private final UUID mapId = UUID.randomUUID();
    private final UUID siteId = UUID.randomUUID();
    private final Clock clock = mock(Clock.class);
    private final RemovedSites removed = new RemovedSites(clock);

    @BeforeEach
    void setUp() {
        when(clock.instant()).thenReturn(START);
        removed.keep(mapId, siteId);
    }

    @Test
    void anIdIsKeptForItsOwnMapOnly_untilItIsTooLate() {
        assertThat(removed.isKeptElsewhere(mapId, siteId)).isFalse();
        assertThat(removed.isKeptElsewhere(UUID.randomUUID(), siteId)).isTrue();

        when(clock.instant()).thenReturn(START.plus(RemovedSites.KEEP));
        removed.sweep();
        assertThat(removed.isKeptElsewhere(UUID.randomUUID(), siteId)).as("just in time").isTrue();

        when(clock.instant()).thenReturn(START.plus(RemovedSites.KEEP).plus(Duration.ofSeconds(1)));
        removed.sweep();
        assertThat(removed.isKeptElsewhere(UUID.randomUUID(), siteId)).isFalse();
        assertThat(removed.kept()).isZero();
    }

    @Test
    void aMapKeepsItsLatest_andTakesNothingFromAnother() {
        UUID busy = UUID.randomUUID();
        UUID first = UUID.randomUUID();
        when(clock.instant()).thenReturn(START.plusSeconds(1));
        removed.keep(busy, first);
        when(clock.instant()).thenReturn(START.plusSeconds(2));
        for (int i = 0; i < RemovedSites.KEPT; i++) {
            removed.keep(busy, UUID.randomUUID());
        }

        assertThat(removed.isKeptElsewhere(mapId, first)).isFalse();
        assertThat(removed.isKeptElsewhere(busy, siteId)).isTrue();
        assertThat(removed.kept()).isEqualTo(RemovedSites.KEPT + 1);
    }
}
