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

    private final UUID sessionId = UUID.randomUUID();
    private final UUID mapId = UUID.randomUUID();
    private final Clock clock = mock(Clock.class);
    private final TravelSuggestions suggestions = new TravelSuggestions(clock);
    private final TravelSuggestionDto alices = new TravelSuggestionDto(UUID.randomUUID(), List.of(1), TravelWay.FOOT,
            mapId);
    private final TravelSuggestionDto bos = new TravelSuggestionDto(UUID.randomUUID(), List.of(2), TravelWay.FOOT,
            mapId);

    @BeforeEach
    void setUp() {
        when(clock.instant()).thenReturn(START);
        suggestions.put(sessionId, mapId, alices);
    }

    @Test
    void oneTooOldIsLetGoOf_andWhoseItWasIsTold() {
        when(clock.instant()).thenReturn(START.plus(TravelSuggestions.KEEP));
        suggestions.put(sessionId, mapId, bos);
        assertThat(suggestions.withOld()).as("just in time").isEmpty();
        assertThat(suggestions.removeOld(mapId)).isEmpty();

        when(clock.instant()).thenReturn(START.plus(TravelSuggestions.KEEP).plusSeconds(1));
        assertThat(suggestions.withOld()).containsExactly(new TravelSuggestions.OnMap(sessionId, mapId));
        assertThat(suggestions.removeOld(mapId)).containsExactly(alices.participantId());
        assertThat(suggestions.on(mapId)).containsExactly(bos);

        when(clock.instant()).thenReturn(START.plus(TravelSuggestions.KEEP.multipliedBy(3)));
        assertThat(suggestions.removeOld(mapId)).containsExactly(bos.participantId());
        assertThat(suggestions.maps()).isZero();
        assertThat(suggestions.removeOld(mapId)).isEmpty();
    }

    /** What was found old may have been suggested anew before its campaign's turn came. */
    @Test
    void oneSuggestedAnewMeanwhileStays() {
        when(clock.instant()).thenReturn(START.plus(TravelSuggestions.KEEP).plusSeconds(1));
        assertThat(suggestions.withOld()).hasSize(1);
        suggestions.put(sessionId, mapId, alices);

        assertThat(suggestions.removeOld(mapId)).isEmpty();
        assertThat(suggestions.on(mapId)).containsExactly(alices);
    }

    @Test
    void aMapLeftWithoutAnyIsForgotten() {
        suggestions.remove(mapId, alices.participantId());

        assertThat(suggestions.withOld()).containsExactly(new TravelSuggestions.OnMap(sessionId, mapId));
        assertThat(suggestions.removeOld(mapId)).isEmpty();
        assertThat(suggestions.maps()).isZero();
    }
}
