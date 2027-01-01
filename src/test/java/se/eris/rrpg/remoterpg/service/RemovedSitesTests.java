package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.TravelSite;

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
        removed.keep(mapId, site(siteId), false);
    }

    @Test
    void anIdIsKeptForItsOwnMapOnly_untilItIsTooLate() {
        assertThat(removed.isKeptElsewhere(mapId, siteId)).isFalse();
        assertThat(removed.isKeptElsewhere(UUID.randomUUID(), siteId)).isTrue();
        assertThat(removed.isKept(mapId, siteId)).isTrue();
        assertThat(removed.isKept(UUID.randomUUID(), siteId)).isFalse();

        when(clock.instant()).thenReturn(START.plus(RemovedSites.KEEP));
        removed.sweep();
        assertThat(removed.isKeptElsewhere(UUID.randomUUID(), siteId)).as("just in time").isTrue();

        when(clock.instant()).thenReturn(START.plus(RemovedSites.KEEP).plus(Duration.ofSeconds(1)));
        removed.sweep();
        assertThat(removed.isKeptElsewhere(UUID.randomUUID(), siteId)).isFalse();
        assertThat(removed.kept()).isZero();
    }

    @Test
    void oneNotHiddenIsShownAgain_whereExploredOnlyIfThePlayersKnewIt() {
        UUID town = UUID.randomUUID();
        removed.keep(mapId, site(town), true);

        assertThat(removed.mayBeShownAgain(mapId, town, true)).isTrue();
        assertThat(removed.mayBeShownAgain(mapId, town, false)).isTrue();
        assertThat(removed.mayBeShownAgain(mapId, siteId, false)).isTrue();
        assertThat(removed.mayBeShownAgain(mapId, siteId, true)).as("they did not know it").isFalse();
    }

    @Test
    void oneHidden_orNotKnownHereAnyMore_isNeverShownAgain() {
        UUID secret = UUID.randomUUID();
        TravelSite cave = site(secret);
        cave.setHidden(true);
        removed.keep(mapId, cave, false);

        assertThat(removed.mayBeShownAgain(mapId, secret, false)).isFalse();
        assertThat(removed.mayBeShownAgain(UUID.randomUUID(), siteId, false)).as("of another map").isFalse();
        when(clock.instant()).thenReturn(START.plus(RemovedSites.KEEP).plusSeconds(1));
        removed.sweep();
        assertThat(removed.mayBeShownAgain(mapId, siteId, false)).as("too late").isFalse();
    }

    @Test
    void aMapKeepsItsLatest_andTakesNothingFromAnother() {
        UUID busy = UUID.randomUUID();
        UUID first = UUID.randomUUID();
        when(clock.instant()).thenReturn(START.plusSeconds(1));
        removed.keep(busy, site(first), false);
        when(clock.instant()).thenReturn(START.plusSeconds(2));
        for (int i = 0; i < RemovedSites.KEPT; i++) {
            removed.keep(busy, site(UUID.randomUUID()), false);
        }

        assertThat(removed.isKeptElsewhere(mapId, first)).isFalse();
        assertThat(removed.isKeptElsewhere(busy, siteId)).isTrue();
        assertThat(removed.kept()).isEqualTo(RemovedSites.KEPT + 1);
    }

    @Test
    void howLongItsTextsWereIsKnownOnItsOwnMapUntilItIsTooLate() {
        TravelSite cave = site(siteId);
        cave.setName("Cave");
        cave.setPlayerText("A narrow opening");
        cave.setGmText("Six at night");
        removed.keep(mapId, cave, false);

        assertThat(removed.lengthsOf(mapId, siteId)).isEqualTo(new SiteLengths(4, 16, 12));
        assertThat(removed.lengthsOf(UUID.randomUUID(), siteId)).isEqualTo(SiteLengths.NONE);
        assertThat(removed.lengthsOf(mapId, UUID.randomUUID())).isEqualTo(SiteLengths.NONE);

        when(clock.instant()).thenReturn(START.plus(RemovedSites.KEEP).plus(Duration.ofSeconds(1)));
        removed.sweep();
        assertThat(removed.lengthsOf(mapId, siteId)).isEqualTo(SiteLengths.NONE);
    }

    private static TravelSite site(UUID id) {
        TravelSite site = new TravelSite(id, UUID.randomUUID(), UUID.randomUUID());
        site.setName("Ruin");
        site.setPlayerText("");
        site.setGmText("");
        return site;
    }
}
