package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Which times the database can hold: those in the years 1 to 9999, which Postgres keeps. */
class StorableTimesTests {

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"0001-01-01T00:00:00Z", "2026-12-19T18:00:00Z", "9999-12-31T23:59:59.999999Z"})
    void timesInTheYearsKeptAreStorable(Instant time) {
        assertThat(StorableTimes.isStorable(time)).isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {"+300000-01-01T00:00:00Z", "+10000-01-01T00:00:00Z", "0000-12-31T23:59:59Z",
            "-1000000-01-01T00:00:00Z"})
    void timesOutsideThemAreNot(Instant time) {
        assertThat(StorableTimes.isStorable(time)).isFalse();
    }

    /** A row, or a row of its children, with a time the database cannot hold is refused. */
    @Test
    void aRowOrAChildRowWithATimeOutsideTheYearsKeptIsRefused() {
        Rows.ClockRow now = clock(Instant.parse("2026-12-19T18:00:00Z"));
        Rows.ClockRow far = clock(Instant.parse("+300000-01-01T00:00:00Z"));

        assertThatCode(() -> StorableTimes.check(Stored.of(now))).doesNotThrowAnyException();
        assertThatThrownBy(() -> StorableTimes.check(Stored.of(far)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("years 1 to 9999");
        assertThatThrownBy(() -> StorableTimes.check(new Stored(now, List.of(List.of(now, far)))))
                .isInstanceOf(ResponseStatusException.class);
    }

    private static Rows.ClockRow clock(Instant createdAt) {
        return new Rows.ClockRow(UUID.randomUUID(), UUID.randomUUID(), "Doom", 4, 0, "CLOCK", true, false, false,
                createdAt);
    }
}
