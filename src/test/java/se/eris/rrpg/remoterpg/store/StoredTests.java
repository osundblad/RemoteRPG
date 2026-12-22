package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** A stored thing's rows. */
class StoredTests {

    @Test
    void aStoredThingsRowsAreItsOwnThenThoseOfItsChildren_inOrder() {
        Rows.ClockRow row = clock("Row");
        Rows.ClockRow first = clock("First");
        Rows.ClockRow second = clock("Second");
        Rows.ClockRow third = clock("Third");
        List<Record> rows = new ArrayList<>();

        new Stored(row, List.of(List.of(first, second), List.of(), List.of(third))).forEachRow(rows::add);

        assertThat(rows).containsExactly(row, first, second, third);
    }

    private static Rows.ClockRow clock(String name) {
        return new Rows.ClockRow(UUID.randomUUID(), UUID.randomUUID(), name, 4, 0, "CLOCK", true, false, false,
                Instant.parse("2026-12-19T18:00:00Z"));
    }
}
