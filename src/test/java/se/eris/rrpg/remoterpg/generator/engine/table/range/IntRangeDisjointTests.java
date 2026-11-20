package se.eris.rrpg.remoterpg.generator.engine.table.range;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;

/** Whether a range overlaps ranges kept so far is found from a sorted index, the same as by comparing every pair. */
class IntRangeDisjointTests {

    private static IntRange random(Random random) {
        Integer from = random.nextInt(10) == 0 ? null : random.nextInt(200) - 100;
        Integer to = random.nextInt(10) == 0 ? null : (from == null ? random.nextInt(200) - 100 : from + random.nextInt(10));
        if (from != null && to != null && to < from) {
            to = from;
        }
        return new IntRange(from, to);
    }

    @ParameterizedTest
    @ValueSource(longs = {1, 2, 3, 4, 5, 6, 7, 8})
    void findsTheSameOverlapsAsComparingEveryPair(long seed) {
        Random random = new Random(seed);
        IntRange.Disjoint index = new IntRange.Disjoint();
        List<IntRange> kept = new ArrayList<>();
        for (int i = 0; i < 400; i++) {
            IntRange range = random(random);
            boolean byEveryPair = kept.stream().anyMatch(range::overlap);

            assertThat(index.overlaps(range)).as("%s against %s", range, kept).isEqualTo(byEveryPair);
            if (!byEveryPair) {
                index.add(range);
                kept.add(range);
            }
        }
    }

    /** A table of a couple of hundred thousand rows is checked in a moment, not in the minutes every pair would take. */
    @Test
    void manyRowsAreCheckedQuickly() {
        assertTimeoutPreemptively(Duration.ofSeconds(5), () -> {
            IntRange.Disjoint index = new IntRange.Disjoint();
            for (int i = 0; i < 200_000; i++) {
                IntRange row = IntRange.single(i);
                assertThat(index.overlaps(row)).isFalse();
                index.add(row);
            }
            assertThat(index.overlaps(IntRange.range(150_000, 150_002))).isTrue();
        });
    }
}
