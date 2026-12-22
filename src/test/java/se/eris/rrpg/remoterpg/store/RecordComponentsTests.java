package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** The components of one type of a row. */
class RecordComponentsTests {

    private static final Instant CREATED = Instant.parse("2026-12-19T18:00:00Z");

    @Test
    void givesTheValuesOfTheComponentsOfExactlyItsType_inOrder_withoutNulls() {
        List<String> texts = new ArrayList<>();
        List<Instant> times = new ArrayList<>();
        List<Object> objects = new ArrayList<>();

        RecordComponents.ofType(String.class).forEachValue(clock("Doom"), texts::add);
        RecordComponents.ofType(String.class).forEachValue(clock(null), texts::add);
        RecordComponents.ofType(Instant.class).forEachValue(clock("Doom"), times::add);
        RecordComponents.ofType(Object.class).forEachValue(clock("Doom"), objects::add);

        assertThat(texts).containsExactly("Doom", "CLOCK", "CLOCK");
        assertThat(times).containsExactly(CREATED);
        assertThat(objects).isEmpty();
    }

    private static Rows.ClockRow clock(String name) {
        return new Rows.ClockRow(UUID.randomUUID(), UUID.randomUUID(), name, 4, 0, "CLOCK", true, false, false,
                CREATED);
    }
}
