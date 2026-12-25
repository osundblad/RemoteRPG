package se.eris.rrpg.remoterpg.security;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcOperations;
import org.springframework.transaction.support.TransactionOperations;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * The sessions kept in memory: one is kept only as the database held it with nothing written since, let go by
 * whatever writes it, and only when it was last used waits to be written.
 */
class KeptSessionsTests {

    private static final Instant NOW = Instant.parse("2026-12-24T12:00:00Z");
    private static final Duration HALF_A_DAY = Duration.ofHours(12);

    private final JdbcOperations jdbc = mock(JdbcOperations.class);
    private final AtomicReference<Instant> now = new AtomicReference<>(NOW);
    private final Clock clock = new Clock() {
        @Override
        public ZoneOffset getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(java.time.ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now.get();
        }
    };
    private final KeptSessions kept = sessions(true, 3, Duration.ofSeconds(30));

    private KeptSessions sessions(boolean enabled, int most, Duration flushDelay) {
        return new KeptSessions(jdbc, TransactionOperations.withoutTransaction(), enabled, most, flushDelay, clock);
    }

    private static KeptSessions.Entry entry(String id, Instant lastAccessed) {
        return new KeptSessions.Entry(id, NOW.minusSeconds(3600), lastAccessed, HALF_A_DAY, Map.of());
    }

    private KeptSessions.Entry keep(KeptSessions in, String id) {
        return in.keep(id, in.stamp(id), () -> entry(id, NOW));
    }

    @Test
    void aSessionReadWithNothingWrittenSinceIsKept() {
        KeptSessions.Entry entry = keep(kept, "a");

        assertThat(entry).isNotNull();
        assertThat(kept.kept("a")).isSameAs(entry);
        assertThat(kept.kept("b")).isNull();
        assertThat(kept.size()).isEqualTo(1);
    }

    @Test
    void aSessionReadWhileItWasWrittenIsNotKept() {
        long stamp = kept.stamp("a");

        kept.changed("a"); // a write began, or ended, while it was read

        assertThat(kept.keep("a", stamp, () -> entry("a", NOW))).isNull();
        assertThat(kept.kept("a")).isNull();
        assertThat(keep(kept, "a")).as("read again").isNotNull();
    }

    @Test
    void whatWritesASessionLetsGoOfIt() {
        keep(kept, "a");
        keep(kept, "b");

        kept.changed("a");

        assertThat(kept.kept("a")).isNull();
        assertThat(kept.kept("b")).isNotNull();
    }

    @Test
    void noMoreAreKeptThanSet_andNoneWhenSwitchedOff() {
        keep(kept, "a");
        keep(kept, "b");
        keep(kept, "c");

        assertThat(keep(kept, "d")).isNull();
        kept.changed("a");
        assertThat(keep(kept, "d")).isNotNull();

        KeptSessions off = sessions(false, 3, Duration.ofSeconds(30));
        assertThat(off.enabled()).isFalse();
        assertThat(keep(off, "a")).isNull();
    }

    @Test
    void aSessionThatHasRunOutIsLetGo_asSpringSessionJudgesOne() {
        KeptSessions.Entry entry = keep(kept, "a");
        now.set(NOW.plus(HALF_A_DAY).minusMillis(1));
        assertThat(entry.expired(now.get())).isFalse();
        assertThat(kept.kept("a")).isNotNull();

        now.set(NOW.plus(HALF_A_DAY));

        assertThat(kept.kept("a")).isNull();
        assertThat(kept.size()).isZero();
        assertThat(new KeptSessions.Entry("n", NOW, NOW, Duration.ofSeconds(-1), Map.of()).expired(now.get()))
                .as("one kept for good").isFalse();
    }

    @Test
    void whenASessionWasUsedWaits_andOnlyTheLatestCounts() {
        KeptSessions.Entry entry = keep(kept, "a");

        kept.used(entry, NOW.plusSeconds(20));
        kept.used(entry, NOW.plusSeconds(10));

        assertThat(entry.lastAccessed()).isEqualTo(NOW.plusSeconds(20));
        verifyNoInteractions(jdbc);
    }

    @Test
    void aFlushWritesWhenTheSessionsWereUsed_thoseTheDatabaseDoesNotHave_once() {
        KeptSessions.Entry a = keep(kept, "a");
        keep(kept, "b"); // not used since it was read
        kept.used(a, NOW.plusSeconds(20));
        when(jdbc.batchUpdate(eq(KeptSessions.TOUCH), anyList())).thenReturn(new int[]{1});

        kept.flush();
        kept.flush();

        @SuppressWarnings("unchecked")
        org.mockito.ArgumentCaptor<List<Object[]>> rows = org.mockito.ArgumentCaptor.forClass(List.class);
        verify(jdbc, times(1)).batchUpdate(eq(KeptSessions.TOUCH), rows.capture());
        long used = NOW.plusSeconds(20).toEpochMilli();
        assertThat(rows.getValue()).singleElement()
                .satisfies(row -> assertThat(row).containsExactly(used, used + HALF_A_DAY.toMillis(), "a"));
    }

    @Test
    void aFlushThatFailsIsTriedAgain() {
        KeptSessions.Entry a = keep(kept, "a");
        kept.used(a, NOW.plusSeconds(20));
        when(jdbc.batchUpdate(eq(KeptSessions.TOUCH), anyList()))
                .thenThrow(new IllegalStateException("The database is away")).thenReturn(new int[]{1});

        assertThatThrownBy(kept::flush).hasMessage("The database is away");
        kept.flush();

        verify(jdbc, times(2)).batchUpdate(eq(KeptSessions.TOUCH), anyList());
        assertThat(kept.kept("a")).isNotNull();
    }

    /** Deleted there, by hand or as run out: nobody told. */
    @Test
    void aSessionWhoseRowIsGoneIsLetGoAtTheFlush() {
        KeptSessions.Entry a = keep(kept, "a");
        KeptSessions.Entry b = keep(kept, "b");
        kept.used(a, NOW.plusSeconds(20));
        kept.used(b, NOW.plusSeconds(20));
        when(jdbc.batchUpdate(eq(KeptSessions.TOUCH), anyList())).thenAnswer(call -> {
            List<Object[]> rows = call.getArgument(1);
            return rows.stream().mapToInt(row -> row[2].equals("a") ? 0 : 1).toArray();
        });

        kept.flush();

        assertThat(kept.kept("a")).isNull();
        assertThat(kept.kept("b")).isNotNull();
    }

    @Test
    void withNoDelayASessionsUseIsWrittenAtOnce_andBeforeItIsReadAgainInAnyCase() {
        KeptSessions atOnce = sessions(true, 3, Duration.ZERO);
        KeptSessions.Entry entry = keep(atOnce, "a");
        when(jdbc.batchUpdate(eq(KeptSessions.TOUCH), anyList())).thenReturn(new int[]{1});

        atOnce.used(entry, NOW.plusSeconds(5));
        verify(jdbc, times(1)).batchUpdate(eq(KeptSessions.TOUCH), anyList());

        KeptSessions.Entry waiting = keep(kept, "b");
        kept.used(waiting, NOW.plusSeconds(5));
        kept.write(waiting, NOW);
        kept.write(waiting, NOW);
        verify(jdbc, times(2)).batchUpdate(eq(KeptSessions.TOUCH), anyList());
        kept.write(entry("c", NOW), NOW);
        verify(jdbc, times(2)).batchUpdate(eq(KeptSessions.TOUCH), anyList());
    }

    /** Spring Session's cleanup, each minute, takes the rows that have run out as the database has them. */
    @Test
    void aSessionAboutToRunOutAsTheDatabaseHasItIsWrittenAtOnce_andItsRequestAnsweredEvenIfThatFails() {
        KeptSessions.Entry entry = kept.keep("a", kept.stamp("a"),
                () -> entry("a", NOW.minus(HALF_A_DAY).plusSeconds(50)));
        when(jdbc.batchUpdate(eq(KeptSessions.TOUCH), anyList())).thenThrow(new IllegalStateException("away"))
                .thenReturn(new int[]{1});

        kept.used(entry, NOW);
        assertThat(entry.lastAccessed()).as("used, though it could not be written").isEqualTo(NOW);
        kept.used(entry, NOW.plusSeconds(1));
        kept.used(entry, NOW.plusSeconds(2));

        verify(jdbc, times(2)).batchUpdate(eq(KeptSessions.TOUCH), anyList());
    }

    @Test
    void whatWaitsIsWrittenInTheBackground_andTriedAgainWhenTheDatabaseWasAway() {
        KeptSessions often = sessions(true, 3, Duration.ofMillis(20));
        KeptSessions.Entry entry = keep(often, "a");
        when(jdbc.batchUpdate(eq(KeptSessions.TOUCH), anyList())).thenThrow(new IllegalStateException("away"))
                .thenThrow(new IllegalStateException("away")).thenReturn(new int[]{1});
        often.used(entry, NOW.plusSeconds(20));

        often.start();
        try {
            verify(jdbc, timeout(5_000).times(3)).batchUpdate(eq(KeptSessions.TOUCH), anyList());
        } finally {
            often.stop();
        }

        assertThat(often.isRunning()).isFalse();
        assertThat(often.getPhase()).isLessThan(org.springframework.boot.web.server.context
                .WebServerApplicationContext.START_STOP_LIFECYCLE_PHASE);
    }

    @Test
    void switchedOffNothingRunsInTheBackground() {
        KeptSessions off = sessions(false, 3, Duration.ofMillis(20));

        off.start();
        off.stop();

        verifyNoInteractions(jdbc);
    }

    @Test
    void nothingRunsInTheBackground_andTheStopWritesWhatWaits() {
        KeptSessions.Entry a = keep(kept, "a");
        kept.used(a, NOW.plusSeconds(20));
        when(jdbc.batchUpdate(eq(KeptSessions.TOUCH), anyList())).thenReturn(new int[]{1});
        kept.start();
        assertThat(kept.isRunning()).isTrue();
        verify(jdbc, never()).batchUpdate(eq(KeptSessions.TOUCH), anyList());

        kept.stop();

        assertThat(kept.isRunning()).isFalse();
        verify(jdbc, times(1)).batchUpdate(eq(KeptSessions.TOUCH), anyList());
    }

    @Test
    void aStopThatCannotWriteStopsAllTheSame() {
        KeptSessions.Entry a = keep(kept, "a");
        kept.used(a, NOW.plusSeconds(20));
        when(jdbc.batchUpdate(eq(KeptSessions.TOUCH), anyList())).thenThrow(new IllegalStateException("away"));
        kept.start();

        kept.stop();

        assertThat(kept.isRunning()).isFalse();
    }
}
