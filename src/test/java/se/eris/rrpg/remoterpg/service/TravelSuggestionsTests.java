package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.TravelWay;
import se.eris.rrpg.remoterpg.dto.TravelSuggestionDto;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** How long the routes the players suggest are kept. */
class TravelSuggestionsTests {

    private static final Instant START = Instant.parse("2026-12-27T18:00:00Z");

    private final UUID mapId = UUID.randomUUID();
    private final Clock clock = mock(Clock.class);
    private final TravelSuggestions suggestions = new TravelSuggestions(clock);
    private final TravelSuggestionDto alices = new TravelSuggestionDto(UUID.randomUUID(), List.of(1), TravelWay.FOOT);
    private final TravelSuggestionDto bos = new TravelSuggestionDto(UUID.randomUUID(), List.of(2), TravelWay.FOOT);

    @BeforeEach
    void setUp() {
        when(clock.instant()).thenReturn(START);
        suggestions.put(mapId, alices);
    }

    @Test
    void oneTooOldIsForgotten_alsoWhereNobodyPlays() {
        when(clock.instant()).thenReturn(START.plus(TravelSuggestions.KEEP));
        suggestions.put(mapId, bos);
        suggestions.sweep();
        assertThat(suggestions.on(mapId)).as("just in time").containsExactlyInAnyOrder(alices, bos);

        when(clock.instant()).thenReturn(START.plus(TravelSuggestions.KEEP).plusSeconds(1));
        suggestions.sweep();
        assertThat(suggestions.on(mapId)).containsExactly(bos);

        when(clock.instant()).thenReturn(START.plus(TravelSuggestions.KEEP.multipliedBy(3)));
        suggestions.sweep();
        assertThat(suggestions.maps()).isZero();
    }

    @Test
    void aMapLeftWithoutAnyIsForgotten() {
        suggestions.remove(mapId, alices.participantId());

        suggestions.sweep();

        assertThat(suggestions.maps()).isZero();
    }
}
