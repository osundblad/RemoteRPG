package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** How long it is known that a move hid a site. */
class SitesHiddenByMovesTests {

    private static final Instant START = Instant.parse("2026-12-31T10:00:00Z");

    private final UUID mapId = UUID.randomUUID();
    private final UUID siteId = UUID.randomUUID();
    private final Clock clock = mock(Clock.class);
    private final SitesHiddenByMoves hidden = new SitesHiddenByMoves(clock);

    @Test
    void oneIsKnownUntilItIsForgotten() {
        when(clock.instant()).thenReturn(START);
        hidden.add(mapId, siteId);
        assertThat(hidden.contains(mapId, siteId)).isTrue();
        assertThat(hidden.contains(mapId, UUID.randomUUID())).isFalse();

        assertThat(hidden.contains(UUID.randomUUID(), siteId)).as("on another map").isFalse();

        hidden.forget(mapId, siteId);
        assertThat(hidden.contains(mapId, siteId)).isFalse();
        assertThat(hidden.maps()).isZero();
    }

    @Test
    void oneHiddenLongAgoIsLetGoOf() {
        when(clock.instant()).thenReturn(START);
        hidden.add(mapId, siteId);

        when(clock.instant()).thenReturn(START.plus(SitesHiddenByMoves.KEEP));
        hidden.sweep();
        assertThat(hidden.contains(mapId, siteId)).as("just in time").isTrue();

        when(clock.instant()).thenReturn(START.plus(SitesHiddenByMoves.KEEP).plusSeconds(1));
        hidden.sweep();
        assertThat(hidden.contains(mapId, siteId)).isFalse();
        assertThat(hidden.maps()).isZero();
    }

    @Test
    void thoseOfADeletedMapGoWithIt() {
        UUID other = UUID.randomUUID();
        when(clock.instant()).thenReturn(START);
        hidden.add(mapId, siteId);
        hidden.add(other, siteId);

        hidden.forgetMaps(List.of(mapId));

        assertThat(hidden.contains(mapId, siteId)).isFalse();
        assertThat(hidden.contains(other, siteId)).isTrue();
    }
}
