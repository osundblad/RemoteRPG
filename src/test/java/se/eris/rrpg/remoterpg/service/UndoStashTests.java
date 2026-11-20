package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** The undo stash keeps deletions a while, for their deleter only, and a campaign's newest few. */
class UndoStashTests {

    private final UUID session = UUID.randomUUID();
    private final UUID map = UUID.randomUUID();
    private final UUID gm = UUID.randomUUID();

    /** A clock that stands still until moved. */
    private static final class TestClock extends Clock {
        Instant now = Instant.parse("2026-01-01T00:00:00Z");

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
            return now;
        }
    }

    @Test
    void keepsNothingWithoutAnUndoId() {
        assertThat(new UndoStash(Duration.ofMinutes(30), 50, new TestClock()).entry(null, session, map, gm)).isNull();
    }

    @Test
    void gathersDeletionsWithTheSameUndoIdAndRefusesItForAnythingElse() {
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 50, new TestClock());
        UUID undoId = UUID.randomUUID();
        UndoStash.Deleted first = stash.entry(undoId, session, map, gm);

        assertThat(stash.entry(undoId, session, map, gm)).isSameAs(first);
        assertThatThrownBy(() -> stash.entry(undoId, session, map, UUID.randomUUID()))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> stash.entry(undoId, session, UUID.randomUUID(), gm))
                .isInstanceOf(ResponseStatusException.class);
    }

    @Test
    void forgetsWhatHasBeenKeptTooLong() {
        TestClock clock = new TestClock();
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 50, clock);
        UUID undoId = UUID.randomUUID();
        stash.entry(undoId, session, map, gm);

        clock.now = clock.now.plus(Duration.ofMinutes(31));

        assertThatThrownBy(() -> stash.take(undoId, session, gm))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Too late to undo");
    }

    @Test
    void keepsTheNewestOfACampaign() {
        TestClock clock = new TestClock();
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 2, clock);
        UUID oldest = UUID.randomUUID();
        UUID middle = UUID.randomUUID();
        UUID newest = UUID.randomUUID();
        UUID otherCampaigns = UUID.randomUUID();
        for (UUID id : new UUID[]{oldest, middle, newest}) {
            stash.entry(id, session, map, gm);
            clock.now = clock.now.plusSeconds(1);
        }
        stash.entry(otherCampaigns, UUID.randomUUID(), map, gm);

        assertThatThrownBy(() -> stash.take(oldest, session, gm)).isInstanceOf(ResponseStatusException.class);
        assertThat(stash.take(middle, session, gm)).isNotNull();
        assertThat(stash.take(newest, session, gm)).isNotNull();
    }

    @Test
    void givesItOnlyToItsDeleterOnceAndKeepsItForThemWhenSomebodyElseAsks() {
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 50, new TestClock());
        UUID undoId = UUID.randomUUID();
        stash.entry(undoId, session, map, gm);

        assertThatThrownBy(() -> stash.take(undoId, session, UUID.randomUUID()))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Only the one who deleted it");
        assertThat(stash.take(undoId, session, gm)).isNotNull();
        assertThatThrownBy(() -> stash.take(undoId, session, gm)).isInstanceOf(ResponseStatusException.class);
    }
}
