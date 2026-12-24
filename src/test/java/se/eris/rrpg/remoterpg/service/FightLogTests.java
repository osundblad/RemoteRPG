package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.dto.CombatLogLine;
import se.eris.rrpg.remoterpg.repository.FightLogRepository;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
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
}
