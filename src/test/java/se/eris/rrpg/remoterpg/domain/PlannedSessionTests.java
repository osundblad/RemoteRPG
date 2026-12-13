package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class PlannedSessionTests {

    private static final Instant START = Instant.parse("2026-12-20T18:00:00.123456789Z");
    private static final Instant NOW = Instant.parse("2026-12-13T09:00:00.987654321Z");

    @Test
    void keepsItsInstantsToTheMicrosecond_asTheDatabaseDoes_soAReloadGivesTheSameTimes() {
        PlannedSession session = new PlannedSession(UUID.randomUUID(), START, 180, "Europe/Stockholm", null, NOW);

        assertThat(session.getStartsAt()).isEqualTo(Instant.parse("2026-12-20T18:00:00.123456Z"));
        assertThat(session.getCreatedAt()).isEqualTo(Instant.parse("2026-12-13T09:00:00.987654Z"));
        assertThat(session.getChangedAt()).isEqualTo(session.getCreatedAt());
        assertThat(session.getUpdatedAt()).isEqualTo(session.getCreatedAt());
    }

    @Test
    void aStartSentAgainWithFinerDigitsIsNoMove() {
        PlannedSession session = new PlannedSession(UUID.randomUUID(), START, 180, "Europe/Stockholm", null, NOW);

        assertThat(session.retime(Instant.parse("2026-12-20T18:00:00.123456001Z"), 180, NOW.plusSeconds(60)))
                .isFalse();
        assertThat(session.getSequence()).isZero();
    }

    @Test
    void aMoveAndACancellingAreKeptToTheMicrosecond() {
        PlannedSession session = new PlannedSession(UUID.randomUUID(), START, 180, "Europe/Stockholm", null, NOW);

        assertThat(session.retime(START.plusSeconds(3600), 180, Instant.parse("2026-12-14T10:00:00.000000999Z")))
                .isTrue();
        assertThat(session.getStartsAt()).isEqualTo(Instant.parse("2026-12-20T19:00:00.123456Z"));
        assertThat(session.getMovedFrom()).isEqualTo(Instant.parse("2026-12-20T18:00:00.123456Z"));
        assertThat(session.getChangedAt()).isEqualTo(Instant.parse("2026-12-14T10:00:00Z"));

        session.cancel(Instant.parse("2026-12-15T10:00:00.000001999Z"));
        assertThat(session.getCancelledAt()).isEqualTo(Instant.parse("2026-12-15T10:00:00.000001Z"));
        assertThat(session.getChangedAt()).isEqualTo(session.getCancelledAt());
        assertThat(session.getUpdatedAt()).isEqualTo(session.getCancelledAt());
    }
}
