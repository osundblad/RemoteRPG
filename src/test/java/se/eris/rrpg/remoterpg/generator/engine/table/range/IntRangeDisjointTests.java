package se.eris.rrpg.remoterpg.generator.engine.table.range;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.Random;
import java.util.function.Function;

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
        IntRange.Disjoint<IntRange> index = new IntRange.Disjoint<>(Function.identity());
        List<IntRange> kept = new ArrayList<>();
        for (int i = 0; i < 400; i++) {
            IntRange range = random(random);
            boolean byEveryPair = kept.stream().anyMatch(range::overlap);

            Optional<IntRange> overlapping = index.overlapping(range);
            assertThat(overlapping.isPresent()).as("%s against %s", range, kept).isEqualTo(byEveryPair);
            overlapping.ifPresent(other -> assertThat(other.overlap(range)).isTrue());
            if (!byEveryPair) {
                index.add(range);
                kept.add(range);
            }
        }
        for (int value = -120; value <= 120; value++) {
            int v = value;
            assertThat(index.containing(value)).isEqualTo(kept.stream().filter(r -> r.contains(v)).findFirst());
        }
    }

    /** What is kept may be anything with a range, such as the rows of a table; the overlapped one is named. */
    @Test
    void theOneOverlappedIsTheOneStartingLastBeforeTheNewRangeEnds() {
        record Row(String name, IntRange range) {
        }
        IntRange.Disjoint<Row> rows = new IntRange.Disjoint<>(Row::range);
        Row low = new Row("low", IntRange.range(1, 2));
        Row high = new Row("high", IntRange.range(5, 6));
        rows.add(low);
        rows.add(high);

        assertThat(rows.overlapping(IntRange.range(1, 10))).contains(high);
        assertThat(rows.overlapping(IntRange.to(1))).contains(low);
        assertThat(rows.overlapping(IntRange.range(3, 4))).isEmpty();
        assertThat(rows.containing(6)).contains(high);
        assertThat(rows.containing(4)).isEmpty();
        assertThat(rows.containing(0)).isEmpty();
    }

    /** A table of a couple of hundred thousand rows is checked in a moment, not in the minutes every pair would take. */
    @Test
    void manyRowsAreCheckedQuickly() {
        assertTimeoutPreemptively(Duration.ofSeconds(5), () -> {
            IntRange.Disjoint<IntRange> index = new IntRange.Disjoint<>(Function.identity());
            for (int i = 0; i < 200_000; i++) {
                IntRange row = IntRange.single(i);
                assertThat(index.overlapping(row)).isEmpty();
                index.add(row);
            }
            assertThat(index.overlapping(IntRange.range(150_000, 150_002))).contains(IntRange.single(150_002));
        });
    }
}
