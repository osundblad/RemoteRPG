package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.test.util.ReflectionTestUtils;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.TravelParty;
import se.eris.rrpg.remoterpg.domain.TravelPartyKind;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TravelWay;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.TravelChange;
import se.eris.rrpg.remoterpg.dto.TravelCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/** How long the journeys are kept. */
class JourneysTests {

    private static final Instant START = Instant.parse("2026-12-27T10:00:00Z");

    private final UUID sessionId = UUID.randomUUID();
    private final UUID mapId = UUID.randomUUID();
    private final ParticipantPrincipal gm = new ParticipantPrincipal(UUID.randomUUID(), sessionId, Role.GM);
    private final TravelMaps travelMaps = mock(TravelMaps.class);
    private final Clock clock = mock(Clock.class);
    private final BoardAccess access = mock(BoardAccess.class);
    private final Journeys journeys = new Journeys(travelMaps, mock(TravelParties.class), access, mock(TimeKeeper.class), clock);

    @BeforeEach
    void setUp() {
        GameMap map = mock(GameMap.class);
        when(map.isRevealed()).thenReturn(true);
        when(map.getSessionId()).thenReturn(sessionId);
        when(access.gmTravelMap(any(), any(), any())).thenReturn(map);
        when(travelMaps.travelable(any(), any(), any())).thenReturn(map);
        when(travelMaps.route(any(), any())).thenReturn(new TravelMaps.Route(0, List.of(1), List.of(60)));
        BoardEvent moved = BoardEvent.travelChanged(mapId, TravelChange.builder().build(), null);
        when(travelMaps.goTo(any(), any(), anyInt())).thenReturn(moved);
        when(travelMaps.party(any(), any())).thenReturn(new TravelParty(mapId, TravelPartyKind.PLAYERS, 0, "Us", null,
                false, 0, List.of()));
        when(clock.instant()).thenReturn(START);
    }

    @Test
    void oneTooOldToTakeBackIsForgotten_asTheNextBegins() {
        UUID first = start();
        when(clock.instant()).thenReturn(START.plus(Journeys.KEEP));
        start();
        assertThat(kept()).as("just in time").hasSize(2);

        when(clock.instant()).thenReturn(START.plus(Journeys.KEEP).plus(Duration.ofSeconds(1)));
        refused(() -> journeys.undo(gm, sessionId, mapId, first), HttpStatus.NOT_FOUND, "Too late");
        start();

        assertThat(kept()).hasSize(2);
    }

    @Test
    void thoseOfACampaignNobodyPlaysAreForgottenToo() {
        start();
        when(clock.instant()).thenReturn(START.plus(Journeys.KEEP));
        journeys.sweep();
        assertThat(kept()).as("just in time").hasSize(1);

        when(clock.instant()).thenReturn(START.plus(Journeys.KEEP).plusSeconds(1));
        journeys.sweep();
        assertThat(kept()).isNull();
    }

    /** Its time passes as the next one begins, which may be the day after. */
    @Test
    void oneNeverEndedIsKeptLonger() {
        when(travelMaps.route(any(), any())).thenReturn(new TravelMaps.Route(0, List.of(1, 2), List.of(60, 60)));
        start();
        when(clock.instant()).thenReturn(START.plus(Journeys.KEEP_UNFINISHED));
        journeys.sweep();
        assertThat(kept()).hasSize(1);

        when(clock.instant()).thenReturn(START.plus(Journeys.KEEP_UNFINISHED).plusSeconds(1));
        journeys.sweep();
        assertThat(kept()).isNull();
    }

    private UUID start() {
        return journeys.start(gm, sessionId, mapId, new TravelCommand(List.of(1), TravelWay.FOOT, null)).journey().id();
    }

    @SuppressWarnings("unchecked")
    private Collection<?> kept() {
        return ((Map<UUID, Collection<?>>) ReflectionTestUtils.getField(journeys, "journeys")).get(sessionId);
    }
}
