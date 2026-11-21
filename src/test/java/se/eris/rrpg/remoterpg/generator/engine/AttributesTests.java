package se.eris.rrpg.remoterpg.generator.engine;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.generator.engine.table.TableEvaluation;
import se.eris.rrpg.remoterpg.generator.engine.table.WeightTable;
import se.eris.rrpg.remoterpg.generator.engine.table.weight.WeightTableEntry;

import java.lang.management.ManagementFactory;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

class AttributesTests {

    @Test
    void mapValuesMapsEveryValueAndKeepsTheOrder() {
        Map<String, List<String>> values = new LinkedHashMap<>();
        values.put("b", List.of("x", "y"));
        values.put("a", List.of("z"));

        Attributes mapped = Attributes.from(values).mapValues(String::toUpperCase);

        assertThat(mapped.attributes()).containsExactly(
                Map.entry("b", List.of("X", "Y")), Map.entry("a", List.of("Z")));
    }

    @Test
    void mapValuesOfNothingIsNothing() {
        assertThat(Attributes.empty().mapValues(v -> v + "!")).isSameAs(Attributes.empty());
    }

    @Test
    void mergedAllAtOnceIsMergedOneAfterTheOther_keysAndValuesInTheSameOrder() {
        List<Attributes> all = new ArrayList<>();
        for (int i = 0; i < 500; i++) {
            Map<String, List<String>> values = new LinkedHashMap<>();
            values.put("k" + (i % 7), List.of("a" + i, "b" + i));
            values.put("k" + (i % 3), List.of("c" + i));
            if (i % 5 == 0) {
                values.put("only" + i, List.of());
            }
            all.add(i % 11 == 0 ? Attributes.empty() : new Attributes(values));
        }

        Attributes merged = Attributes.merged(all);
        Attributes stepByStep = all.stream().reduce(Attributes.empty(), Attributes::merge);

        assertThat(merged).isEqualTo(stepByStep);
        assertThat(merged.attributes().keySet()).containsExactlyElementsOf(stepByStep.attributes().keySet());
        assertThat(merged.get("k1")).containsExactlyElementsOf(stepByStep.get("k1"));
    }

    @Test
    void mergedOfNothingIsNothing() {
        assertThat(Attributes.merged(List.of())).isEqualTo(Attributes.empty());
        assertThat(Attributes.merged(List.of(Attributes.empty(), Attributes.empty())).isEmpty()).isTrue();
    }

    /**
     * A row of as many sub-rolls as a roll may make, each giving an attribute value: its attributes are collected in
     * work that grows with the number of values, not with its square. Measured in the memory the roll takes on the
     * way, which, unlike time, does not depend on how fast the machine is: merging one result after the other copied
     * every value collected so far at each of the 9,999 steps, some fifty million copies, hundreds of megabytes; all
     * at once copies each value once.
     */
    @Test
    void theAttributesOfARowOfThousandsOfSubRolls_areCollectedInLinearWork() {
        assumeTrue(THREADS.isThreadAllocatedMemorySupported(), "this JVM cannot count the memory a thread takes");
        int subRolls = RollBudget.MAX_TABLE_ROLLS - 1; // and the row's own table
        RollResult[] rolled = new RollResult[1];
        rollMany(subRolls, Attributes.from("k", "v")); // classes loaded and code compiled first

        long withoutAttributes = allocatedBy(() -> rollMany(subRolls, Attributes.empty()));
        long withAttributes = allocatedBy(() -> rolled[0] = rollMany(subRolls, Attributes.from("k", "v")));

        assertThat(rolled[0].string()).hasSize(subRolls);
        assertThat(rolled[0].attributes().get("k")).hasSize(subRolls).containsOnly("v");
        assertThat(withAttributes - withoutAttributes).isLessThan(64L * 1024 * 1024);
    }

    private static final com.sun.management.ThreadMXBean THREADS =
            (com.sun.management.ThreadMXBean) ManagementFactory.getThreadMXBean();

    /** How many bytes this thread allocated while {@code work} ran. */
    private static long allocatedBy(Runnable work) {
        long before = THREADS.getCurrentThreadAllocatedBytes();
        work.run();
        return THREADS.getCurrentThreadAllocatedBytes() - before;
    }

    /** Rolls a row of {@code count} rolls of a table whose one row is "a" with {@code attributes}. */
    private static RollResult rollMany(int count, Attributes attributes) {
        WeightTable x = WeightTable.from("x", List.of(WeightTableEntry.from(1, new EvaluatableString("a"), attributes)));
        WeightTable many = WeightTable.from("many",
                List.of(WeightTableEntry.from(1, new EvaluatableString("$[x]".repeat(count)))));
        return TableEvaluation.fromTables(RollContext.of(new BasicEvaluator(), Parameters.from()), List.of(many, x))
                .roll("many");
    }
}
