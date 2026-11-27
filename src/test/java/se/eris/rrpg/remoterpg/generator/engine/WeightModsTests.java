package se.eris.rrpg.remoterpg.generator.engine;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.stream.Stream;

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

        assertThat(mods.getAdaptedWeight(5, Parameters.empty(), _ -> true)).isZero();
        assertThat(mods.getAdaptedWeight(5, Parameters.empty(), _ -> false)).isEqualTo(5);
    }

    @ParameterizedTest(name = "{1} on weight {0} gives {2}")
    @CsvSource({
            "10, *1/2, 5",
            "10, *2/3, 6",
            "10, *0, 0",
            "10, *3, 30",
            "2000000000, *1000, 2147483647",
            "10, /4, 2",
            "1, /4, 1",
            "0, /4, 0",
            "10, +5, 15",
            "10, -3, 7",
            "2000000000, +2000000000, 2147483647",
    })
    void modifiersKeepTheWeightBetweenZeroAndTheLargest(int weight, String mod, int expected) {
        WeightMods mods = WeightMods.from(Map.of("${1}", mod));

        assertThat(mods.getAdaptedWeight(weight, Parameters.empty(), _ -> true)).isEqualTo(expected);
    }

    @Test
    void dividingDoesNotBringBackARowSetToZero() {
        Map<String, String> map = new LinkedHashMap<>();
        map.put("ålder:uråldrig", "=0");
        map.put("ras:dvärg", "/4");
        WeightMods mods = WeightMods.from(map);

        assertThat(mods.getAdaptedWeight(8, Parameters.from("ålder:uråldrig", "ras:dvärg"), _ -> false)).isZero();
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
                e -> e.equals("big"))).isEqualTo(31);
    }

    @Test
    void theConditionPassedIsTheExpressionInTheBraces() {
        WeightMods mods = WeightMods.from(Map.of("${$sty * 2 < 31}", "X"));

        assertThat(mods.getAdaptedWeight(1, Parameters.empty(),
                e -> e.equals("$sty * 2 < 31"))).isZero();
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
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("Unknown operator [%3]");
    }

    @ParameterizedTest(name = "{0} is {1}")
    @CsvSource({"=4, SET", "*1/2, MULTIPLY", "/2, DIVIDE", "+1, ADD", "-1, SUBTRACT", "X, NEVER"})
    void aModifierIsToldByItsFirstCharacter(String text, WeightMods.Op op) {
        assertThat(WeightMods.Op.of(text)).isEqualTo(op);
    }

    @Test
    void modifiersApplyInTheOrderOfTheirOperators_whateverOrderTheyAreWrittenIn() {
        assertThat(Stream.of("X", "-1", "+1", "/2", "*2", "=3").map(WeightMods.Modifier::from)
                .sorted().map(WeightMods.Modifier::sortOrder).toList())
                .containsExactly(0, 1, 2, 3, 4, Integer.MAX_VALUE);
        assertThatThrownBy(() -> WeightMods.Modifier.from(" /0 ")).hasMessage("Division by zero in [/0]");
        assertThatThrownBy(() -> WeightMods.Modifier.from("*1/0")).hasMessage("Division by zero in [*1/0]");
    }
}
