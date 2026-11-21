package se.eris.rrpg.remoterpg.generator.engine;

import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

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
}
