package se.eris.rrpg.remoterpg.generator.engine;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import java.util.LinkedHashMap;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class WeightModsTests {

    @ParameterizedTest
    @CsvSource(value = {"${$sty < 7}|true|$sty < 7", " ${ $sty < 7 } |true|$sty < 7", "race:elf|false|",
            "${|false|", "$sty|false|"}, delimiter = '|')
    void aConditionIsAKeyInDollarBraces(String key, boolean condition, String expression) {
        assertThat(WeightMods.isCondition(key)).isEqualTo(condition);
        if (condition) {
            assertThat(WeightMods.conditionExpression(key)).isEqualTo(expression);
        }
    }

    @Test
    void aConditionAppliesWhileItHolds() {
        WeightMods mods = WeightMods.from(Map.of("${$sty < 7}", "X"));

        assertThat(mods.hasConditions()).isTrue();
        assertThat(mods.getAdaptedWeight(5, Parameters.empty(), _ -> true)).isZero();
        assertThat(mods.getAdaptedWeight(5, Parameters.empty(), _ -> false)).isEqualTo(5);
        assertThat(mods.getAdaptedWeight(5, Parameters.empty())).as("without variables").isEqualTo(5);
    }

    @Test
    void conditionsAndParametersApplyInModifierOrder() {
        Map<String, String> map = new LinkedHashMap<>();
        map.put("${big}", "+1");
        map.put("elf", "*3");
        map.put("${small}", "=2");
        WeightMods mods = WeightMods.from(map);

        // =2, then *3, then +1
        assertThat(mods.getAdaptedWeight(10, Parameters.from("elf"), _ -> true)).isEqualTo(7);
        assertThat(mods.getAdaptedWeight(10, Parameters.from("elf"),
                e -> e.getExpression().equals("big"))).isEqualTo(31);
    }

    @Test
    void theConditionPassedIsTheExpressionInTheBraces() {
        WeightMods mods = WeightMods.from(Map.of("${$sty * 2 < 31}", "X"));

        assertThat(mods.getAdaptedWeight(1, Parameters.empty(),
                e -> e.getExpression().equals("$sty * 2 < 31"))).isZero();
    }

    @ParameterizedTest
    @ValueSource(strings = {"${}", "${  }"})
    void anEmptyConditionIsAnError(String key) {
        assertThatThrownBy(() -> WeightMods.from(Map.of(key, "X")))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("Empty weight condition");
    }

    @Test
    void aConditionNeedsAModifierToo() {
        assertThatThrownBy(() -> WeightMods.from(Map.of("${1}", "%3")))
                .isInstanceOf(IllegalArgumentException.class);
    }
}
