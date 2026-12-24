package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.dto.CombatLogLine;
import se.eris.rrpg.remoterpg.repository.FightLogRepository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** A fight's log while too much waits to be written: its lines are kept only with a fight they are of. */
class FightLogTests {

    private final FightLogRepository kept = mock(FightLogRepository.class);
    private final FightLog log = new FightLog(kept);
    private final UUID sessionId = UUID.randomUUID();
    private final UUID mapId = UUID.randomUUID();
    private final Instant start = Instant.parse("2026-12-24T18:00:00Z");

    private CombatLogLine line(int minute) {
        return new CombatLogLine(start.plusSeconds(60L * minute), 1, "Line " + minute, false);
    }

    @Test
    void aFightWhoseStartWasNotKeptIsStartedAnew_withTheFirstLineThereIsRoomFor() {
        UUID fight = UUID.randomUUID();
        when(kept.start(any(), any(), any())).thenReturn(null, null, fight);
        when(kept.endAny(any(), any(), any())).thenReturn(true);

        log.start(sessionId, mapId, start);
        log.add(sessionId, mapId, List.of(line(1)));
        verify(kept, never()).add(any(), any(), any());
        log.add(sessionId, mapId, List.of(line(2)));
        log.add(sessionId, mapId, List.of(line(3)));

        verify(kept).start(sessionId, mapId, line(2).at());
        verify(kept).add(sessionId, fight, List.of(line(2)));
        verify(kept).add(sessionId, fight, List.of(line(3)));
        assertThat(log.lines(sessionId, mapId, true)).as("the board has all of them")
                .containsExactly(line(1), line(2), line(3));
    }

    /** The database would look through all the fights the map had in a year. */
    @Test
    void aFightIsEndedByItsId_andLookedForOnlyWhenItMayNotBeKnown() {
        UUID first = UUID.randomUUID();
        UUID second = UUID.randomUUID();
        when(kept.start(any(), any(), any())).thenReturn(first, second);
        when(kept.endAny(any(), any(), any())).thenReturn(true);
        when(kept.end(any(), any(), any())).thenReturn(true);

        log.start(sessionId, mapId, start);
        verify(kept).endAny(sessionId, mapId, start); // one from before the server started, maybe
        log.start(sessionId, mapId, start.plusSeconds(1)); // without an end of the first
        verify(kept).end(sessionId, first, start.plusSeconds(1));
        log.end(sessionId, mapId, start.plusSeconds(2));
        verify(kept).end(sessionId, second, start.plusSeconds(2));
        log.start(sessionId, mapId, start.plusSeconds(3));

        verify(kept, times(1)).endAny(any(), any(), any());
        verify(kept, times(2)).end(any(), any(), any());
    }

    @Test
    void aFightWhoseEndWasNotKeptIsLookedForWhenTheNextStarts() {
        when(kept.start(any(), any(), any())).thenReturn(UUID.randomUUID());
        when(kept.endAny(any(), any(), any())).thenReturn(true);
        log.start(sessionId, mapId, start);
        log.end(sessionId, mapId, start.plusSeconds(1)); // no room for it

        log.start(sessionId, mapId, start.plusSeconds(2));

        verify(kept).endAny(sessionId, mapId, start.plusSeconds(2));
    }

    /** Its start may wait to be written: a fight started anew beside it would leave two going on. */
    @Test
    void whenItIsNotSureWhichFightGoesOn_anyIsEndedBeforeOneIsStartedAnew() {
        UUID anew = UUID.randomUUID();
        when(kept.going(sessionId, mapId)).thenReturn(new FightLogRepository.GoingOn(Optional.empty(), false));
        when(kept.endAny(any(), any(), any())).thenReturn(true);
        when(kept.start(any(), any(), any())).thenReturn(anew);
        assertThat(log.lines(sessionId, mapId, true)).isEmpty();

        log.add(sessionId, mapId, List.of(line(1)));

        verify(kept).endAny(sessionId, mapId, line(1).at());
        verify(kept).add(sessionId, anew, List.of(line(1)));
    }

    @Test
    void theFightGoingOnIsReadOnce_withItsLines() {
        UUID fight = UUID.randomUUID();
        when(kept.going(sessionId, mapId)).thenReturn(new FightLogRepository.GoingOn(Optional.of(fight), true));
        when(kept.latest(eq(fight), anyInt())).thenReturn(List.of(line(1)));

        assertThat(log.lines(sessionId, mapId, true)).containsExactly(line(1));
        log.add(sessionId, mapId, List.of(line(2)));

        assertThat(log.lines(sessionId, mapId, true)).containsExactly(line(1), line(2));
        verify(kept, times(1)).going(any(), any());
        verify(kept, never()).endAny(any(), any(), any());
    }
}
