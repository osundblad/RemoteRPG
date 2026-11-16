package se.eris.rrpg.remoterpg.generator.engine;

import org.junit.jupiter.api.Test;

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
}
