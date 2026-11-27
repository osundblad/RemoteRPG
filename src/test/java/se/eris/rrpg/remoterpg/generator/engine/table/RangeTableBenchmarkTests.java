package se.eris.rrpg.remoterpg.generator.engine.table;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatableString;
import se.eris.rrpg.remoterpg.generator.engine.table.range.IntRange;
import se.eris.rrpg.remoterpg.generator.engine.table.range.RangeTableEntry;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;

/**
 * A range table of a few hundred thousand rows (a generated name list, say) is read and rolled on quickly: its rows are
 * checked for overlaps and looked up through sorted indexes, not by comparing every row. The budget is several times
 * what it takes.
 */
class RangeTableBenchmarkTests {

    private static final int ROWS = 300_000;
    private static final int LOOKUPS = 100_000;

    private static RangeTableEntry row(IntRange range) {
        return RangeTableEntry.from(null, range, new EvaluatableString("row " + range));
    }

    @Test
    void aTableOfHundredsOfThousandsOfRowsIsReadAndRolledOnQuickly() {
        List<RangeTableEntry> rows = new ArrayList<>();
        for (int i = 0; i < ROWS; i++) {
            rows.add(row(IntRange.range(2 * i, 2 * i + 1)));
        }
        Random random = new Random(7);

        long started = System.nanoTime();
        assertTimeoutPreemptively(Duration.ofSeconds(10), () -> {
            RangeTable table = RangeTable.from("names", rows);
            for (int i = 0; i < LOOKUPS; i++) {
                int value = random.nextInt(2 * ROWS);
                assertThat(table.get(value).range().contains(value)).isTrue();
            }
        });
        System.out.printf("A range table of %d rows, read and looked up %d times: %d ms%n", ROWS, LOOKUPS,
                (System.nanoTime() - started) / 1_000_000);
    }

    /** The sorted lookup finds the same row as looking at every row would, with gaps, open ends and a fallback. */
    @ParameterizedTest
    @ValueSource(longs = {1, 2, 3, 4})
    void findsTheSameRowAsLookingAtEveryRow(long seed) {
        Random random = new Random(seed);
        List<RangeTableEntry> rows = new ArrayList<>();
        rows.add(row(IntRange.to(-50)));
        int next = -40;
        while (next < 200) {
            int length = random.nextInt(5);
            rows.add(row(IntRange.range(next, next + length)));
            next += length + 1 + random.nextInt(3); // sometimes a gap
        }
        rows.add(row(IntRange.from(next + 5)));
        RangeTable table = RangeTable.from("t", rows);
        List<RangeTableEntry> withRest = new ArrayList<>(rows);
        withRest.add(RangeTableEntry.from(null, IntRange.MATCH_ALL, new EvaluatableString("rest")));
        RangeTable withFallback = RangeTable.from("f", withRest);

        for (int value = -60; value < next + 10; value++) {
            int v = value;
            RangeTableEntry expected = rows.stream().filter(r -> r.contains(v)).findFirst().orElse(null);
            if (expected == null) {
                assertThat(withFallback.get(v).isFallback()).as("value %d", v).isTrue();
            } else {
                assertThat(table.get(v)).as("value %d", v).isSameAs(expected);
            }
        }
    }
}
