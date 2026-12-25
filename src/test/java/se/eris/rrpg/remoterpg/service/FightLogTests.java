package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.dto.CombatLogLine;
import se.eris.rrpg.remoterpg.repository.FightLogRepository;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * A fight's log while too much waits to be written: its lines are kept only with a fight they are of; and how much is
 * kept, in the database and in memory.
 */
class FightLogTests {

    private final FightLogRepository kept = mock(FightLogRepository.class);
    private final FightLog log = new FightLog(kept);
    private final UUID sessionId = UUID.randomUUID();
    private final UUID mapId = UUID.randomUUID();
    private final Instant start = Instant.parse("2026-12-24T18:00:00Z");

    private long now = 1_000_000;

    @BeforeEach
    void noFightGoesOnInTheDatabase() {
        when(kept.going(any(), any())).thenReturn(new FightLogRepository.GoingOn(Optional.empty(), true));
    }

    private CombatLogLine line(int minute) {
        return new CombatLogLine(start.plusSeconds(60L * minute), 1, "Line " + minute, false);
    }

    @Test
    void aFightWhoseStartWasNotKeptIsStartedAnew_withTheFirstLineThereIsRoomFor() {
        UUID fight = UUID.randomUUID();
        when(kept.start(any(), any(), any())).thenReturn(null, null, fight);
        when(kept.endAny(any(), any(), any())).thenReturn(true);

        log.start(sessionId, mapId, start);
        log.add(sessionId, mapId, List.of(line(1)), false);
        verify(kept, never()).add(any(), any(), any());
        log.add(sessionId, mapId, List.of(line(2)), false);
        log.add(sessionId, mapId, List.of(line(3)), false);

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

        log.add(sessionId, mapId, List.of(line(1)), false);

        verify(kept).endAny(sessionId, mapId, line(1).at());
        verify(kept).add(sessionId, anew, List.of(line(1)));
    }

    @Test
    void theFightGoingOnIsReadOnce_withItsLines() {
        UUID fight = UUID.randomUUID();
        when(kept.going(sessionId, mapId)).thenReturn(new FightLogRepository.GoingOn(Optional.of(fight), true));
        when(kept.latest(eq(fight), anyInt())).thenReturn(List.of(line(1)));

        assertThat(log.lines(sessionId, mapId, true)).containsExactly(line(1));
        log.add(sessionId, mapId, List.of(line(2)), false);

        assertThat(log.lines(sessionId, mapId, true)).containsExactly(line(1), line(2));
        verify(kept, times(1)).going(any(), any());
        verify(kept, never()).endAny(any(), any(), any());
    }

    /** What somebody put there, and wrote to, while the database was asked is not put away for what was read. */
    @Test
    void aFightThatStartsWhileTheMapsIsRead_isTheOneThatGoesOn() {
        UUID old = UUID.randomUUID();
        UUID started = UUID.randomUUID();
        when(kept.start(any(), any(), any())).thenReturn(started);
        when(kept.latest(eq(old), anyInt())).thenReturn(List.of(line(1)));
        when(kept.going(sessionId, mapId)).thenAnswer(_ -> {
            log.start(sessionId, mapId, start);
            log.add(sessionId, mapId, List.of(line(2)), false);
            return new FightLogRepository.GoingOn(Optional.of(old), true);
        });

        assertThat(log.lines(sessionId, mapId, true)).containsExactly(line(2));
        log.add(sessionId, mapId, List.of(line(3)), false);

        assertThat(log.lines(sessionId, mapId, true)).containsExactly(line(2), line(3));
        verify(kept).add(sessionId, started, List.of(line(3)));
        verify(kept, times(1)).going(any(), any());
    }

    /** The fight ended, and its log was let go of as there was no room, before what was read is put there. */
    @Test
    void aFightThatEndsAndIsLetGoOfWhileTheMapsIsRead_isNotPutBack() {
        FightLog small = limited(1_300); // three logs, not four
        UUID ended = UUID.randomUUID();
        when(kept.latest(eq(ended), anyInt())).thenReturn(List.of(line(1)));
        when(kept.going(sessionId, mapId)).thenAnswer(_ -> {
            small.end(sessionId, mapId, start);
            for (int i = 0; i < 3; i++) {
                small.add(sessionId, UUID.randomUUID(), List.of(line(2)), false);
            }
            return new FightLogRepository.GoingOn(Optional.of(ended), true);
        }).thenReturn(new FightLogRepository.GoingOn(Optional.empty(), true));

        assertThat(small.lines(sessionId, mapId, true)).isEmpty();

        assertThat(small.lines(sessionId, mapId, true)).isEmpty();
        verify(kept, times(2)).going(sessionId, mapId); // again, as the first may be from before; then it is kept
    }

    /** However often others end it meanwhile, whoever asks has an answer after a few reads. */
    @Test
    void aFightThatKeepsChangingWhileItIsRead_isReadOnlyAFewTimes() {
        FightLog small = limited(1_300); // three logs, not four
        List<Thread> others = new ArrayList<>();
        when(kept.going(sessionId, mapId)).thenAnswer(_ -> {
            Thread other = Thread.ofVirtual().start(() -> {
                small.end(sessionId, mapId, start);
                for (int i = 0; i < 3; i++) {
                    small.add(sessionId, UUID.randomUUID(), List.of(line(2)), false);
                }
            });
            others.add(other);
            other.join(Duration.ofMillis(300)); // the last waits for the read, as it is in the map's own step
            return new FightLogRepository.GoingOn(Optional.empty(), true);
        });

        assertThat(small.lines(sessionId, mapId, true)).isEmpty();

        verify(kept, times(4)).going(sessionId, mapId);
        assertThat(others).allSatisfy(other -> assertThat(other.join(Duration.ofSeconds(5))).isTrue());
    }

    @Test
    void ofTwoWhoReadTheMapsFightAtOnce_bothGetTheSameLog_andItCountsOnce() {
        FightLog small = limited(1_300); // a log of two lines and one of one, not three
        UUID fight = UUID.randomUUID();
        when(kept.latest(eq(fight), anyInt())).thenAnswer(_ -> List.of(line(1)));
        FightLogRepository.GoingOn found = new FightLogRepository.GoingOn(Optional.of(fight), true);
        when(kept.going(sessionId, mapId)).thenAnswer(_ -> {
            small.add(sessionId, mapId, List.of(line(2)), false); // the other, who is done first
            return found;
        }).thenReturn(found);

        assertThat(small.lines(sessionId, mapId, true)).containsExactly(line(1), line(2));
        verify(kept, times(2)).going(sessionId, mapId);

        small.add(sessionId, UUID.randomUUID(), List.of(line(3)), false);
        small.lines(sessionId, mapId, true);
        verify(kept, times(2)).going(sessionId, mapId); // still there: counted once
        small.add(sessionId, UUID.randomUUID(), List.of(line(4)), false);
        small.add(sessionId, UUID.randomUUID(), List.of(line(5)), false);
        small.lines(sessionId, mapId, true);
        verify(kept, times(3)).going(sessionId, mapId); // and was let go of, as what is read counts too
    }

    private FightLog limited(long maxBytes) {
        when(kept.start(any(), any(), any())).thenAnswer(_ -> UUID.randomUUID());
        when(kept.endAny(any(), any(), any())).thenReturn(true);
        when(kept.end(any(), any(), any())).thenReturn(true);
        return new FightLog(kept, maxBytes, () -> now);
    }

    private List<CombatLogLine> lines(int count) {
        return IntStream.range(0, count).mapToObj(this::line).toList();
    }

    @Test
    void aCampaignKeepsSoManyLines_andMoreAsTimePasses_andTheBoardHasThemAll() {
        FightLog paced = limited(FightLog.MAX_BYTES);
        paced.start(sessionId, mapId, start); // counts as one
        paced.add(sessionId, mapId, lines(FightLog.KEPT_AT_ONCE - 2), false);
        paced.add(sessionId, mapId, List.of(line(1)), false);
        verify(kept, times(2)).add(any(), any(), any());

        paced.add(sessionId, mapId, List.of(line(2)), false);
        verify(kept, times(2)).add(any(), any(), any());
        assertThat(paced.lines(sessionId, mapId, true)).hasSize(FightLog.MAX_LINES).endsWith(line(1), line(2));

        now += FightLog.KEPT_INTERVAL_MS;
        paced.add(sessionId, mapId, List.of(line(3)), false);
        paced.add(sessionId, mapId, List.of(line(4)), false);
        verify(kept, times(3)).add(any(), any(), any());

        UUID other = UUID.randomUUID();
        paced.add(other, UUID.randomUUID(), List.of(line(5)), false);
        verify(kept).add(eq(other), any(), any());
    }

    @Test
    void whatThePlayersDoMakesAtMostHalfOfTheLinesKept() {
        FightLog paced = limited(FightLog.MAX_BYTES);
        paced.start(sessionId, mapId, start);
        paced.add(sessionId, mapId, lines(FightLog.KEPT_AT_ONCE / 2), true);
        verify(kept, times(1)).add(any(), any(), any());

        paced.add(sessionId, mapId, List.of(line(1)), true);
        verify(kept, times(1)).add(any(), any(), any());
        paced.add(sessionId, mapId, lines(FightLog.KEPT_AT_ONCE / 2 - 1), false);
        verify(kept, times(2)).add(any(), any(), any());

        now += 2 * FightLog.KEPT_INTERVAL_MS;
        paced.add(sessionId, mapId, List.of(line(2)), true);
        paced.add(sessionId, mapId, List.of(line(3)), true);
        verify(kept, times(3)).add(any(), any(), any());
        paced.add(sessionId, mapId, List.of(line(4)), false);
        verify(kept, times(4)).add(any(), any(), any());
    }

    @Test
    void aStartThatIsNotWrittenYetCountsAsThePlayersWhenAPlayerHasItTriedAgain() {
        FightLog paced = limited(FightLog.MAX_BYTES);
        when(kept.start(any(), any(), any())).thenReturn(null);
        for (int i = 0; i < FightLog.KEPT_AT_ONCE; i++) {
            paced.add(sessionId, mapId, List.of(line(1)), true);
        }
        verify(kept, times(FightLog.KEPT_AT_ONCE / 2)).start(any(), any(), any());

        when(kept.start(any(), any(), any())).thenReturn(UUID.randomUUID());
        paced.add(sessionId, mapId, List.of(line(2)), false);
        verify(kept, times(1)).add(any(), any(), any());
    }

    @Test
    void theStartsOfFightsCountToo_andOneNotKeptIsKeptFromWhenThereIsRoom() {
        FightLog paced = limited(FightLog.MAX_BYTES);
        for (int i = 0; i < FightLog.KEPT_AT_ONCE + 5; i++) {
            paced.start(sessionId, mapId, start);
        }
        verify(kept, times(FightLog.KEPT_AT_ONCE)).start(any(), any(), any());

        now += 2 * FightLog.KEPT_INTERVAL_MS;
        paced.add(sessionId, mapId, List.of(line(7)), false);

        verify(kept).start(sessionId, mapId, line(7).at());
        verify(kept).add(eq(sessionId), any(), eq(List.of(line(7))));
    }

    @Test
    void whenAllLogsTakeTooMuch_theOneUsedLongestAgoIsReadBackFromTheDatabase() {
        FightLog small = limited(1_300);
        UUID second = UUID.randomUUID();
        UUID third = UUID.randomUUID();
        small.add(sessionId, mapId, List.of(line(1)), false); // about 400 bytes each
        small.add(sessionId, second, List.of(line(2)), false);
        small.lines(sessionId, mapId, true); // used last now
        small.add(sessionId, third, lines(2), false);
        UUID fight = UUID.randomUUID();
        when(kept.going(sessionId, second)).thenReturn(new FightLogRepository.GoingOn(Optional.of(fight), true));
        when(kept.latest(fight, FightLog.MAX_LINES)).thenReturn(List.of(line(2)));
        clearInvocations(kept);

        assertThat(small.lines(sessionId, mapId, true)).containsExactly(line(1));
        verify(kept, never()).going(any(), any());
        assertThat(small.lines(sessionId, second, true)).containsExactly(line(2));
        verify(kept).going(sessionId, second);
    }
}
