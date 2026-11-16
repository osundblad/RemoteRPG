package se.eris.rrpg.remoterpg.generator.engine.table;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.generator.VariableContext;
import se.eris.rrpg.remoterpg.generator.engine.Attributes;
import se.eris.rrpg.remoterpg.generator.engine.BasicEvaluator;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatableString;
import se.eris.rrpg.remoterpg.generator.engine.Parameters;
import se.eris.rrpg.remoterpg.generator.engine.RollContext;
import se.eris.rrpg.remoterpg.generator.engine.VariableNotInContextException;
import se.eris.rrpg.remoterpg.generator.engine.table.range.IntRange;
import se.eris.rrpg.remoterpg.generator.engine.table.range.RangeTableEntry;

import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** A range table looks up its value expression, read with the roll's variables, or else the value:N parameter. */
class RangeTableValueTests {

    private final BasicEvaluator evaluator = new BasicEvaluator();

    private static RangeTable skadebonus(String value) {
        return RangeTable.from("skadebonus", value, List.of(
                RangeTableEntry.from("a", IntRange.parse("*-0"), EvaluatableString.from("")),
                RangeTableEntry.from("b", IntRange.parse("1-25"), EvaluatableString.from("d4")),
                RangeTableEntry.from("c", IntRange.parse("26-*"), EvaluatableString.from("${floor($value/10)}d6"))
        ), Set.of(), Set.of(), Attributes.empty());
    }

    private String roll(RangeTable table, Parameters parameters, VariableContext variables) {
        return TableEvaluation.fromTables(RollContext.of(evaluator, parameters, variables), List.of(table))
                .roll(table.getName()).string();
    }

    private static VariableContext variables(Object... nameAndValue) {
        VariableContext variables = VariableContext.newInstance();
        for (int i = 0; i < nameAndValue.length; i += 2) {
            variables.put((String) nameAndValue[i], nameAndValue[i + 1]);
        }
        return variables;
    }

    @ParameterizedTest(name = "value {0} gives [{1}]")
    @CsvSource(value = {"-3|''", "0|''", "1|d4", "25|d4", "26|2d6", "31|3d6", "99|9d6"}, delimiter = '|')
    void theValueExpressionReadsTheVariables(int value, String expected) {
        assertThat(roll(skadebonus("$value"), Parameters.empty(), variables("value", (double) value)))
                .isEqualTo(expected);
    }

    @Test
    void theValueCanBeAnyExpression() {
        assertThat(roll(skadebonus("$STO + $STY"), Parameters.empty(), variables("STO", 11.0, "STY", 20.0)))
                .isEqualTo("3d6");
    }

    @Test
    void withoutAValueExpressionTheParameterIsUsed() {
        assertThat(roll(skadebonus(null), Parameters.from("value:12"), VariableContext.newInstance())).isEqualTo("d4");
        assertThat(roll(skadebonus("  "), Parameters.from("value:12"), VariableContext.newInstance())).isEqualTo("d4");
    }

    @Test
    void theRowReadsTheLookedUpValueAsValue() {
        assertThat(roll(skadebonus(null), Parameters.from("value:31"), VariableContext.newInstance()))
                .isEqualTo("3d6");
    }

    @Test
    void theLookedUpValueStaysInTheRow() {
        VariableContext variables = variables("STO", 31.0);
        roll(skadebonus("$STO"), Parameters.empty(), variables);

        assertThat(variables.get("value")).isEmpty();
    }

    @Test
    void theValueExpressionWinsOverTheParameter() {
        assertThat(roll(skadebonus("$value"), Parameters.from("value:12"), variables("value", 40.0)))
                .isEqualTo("4d6");
    }

    @Test
    void withNeitherTheParameterIsAskedFor() {
        assertThatThrownBy(() -> roll(skadebonus(null), Parameters.empty(), VariableContext.newInstance()))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("needs the parameter value");
    }

    @Test
    void aMissingVariableIsToldAsSuch() {
        assertThatThrownBy(() -> roll(skadebonus("$value"), Parameters.empty(), VariableContext.newInstance()))
                .isInstanceOf(VariableNotInContextException.class)
                .hasMessageContaining("value");
    }

    @ParameterizedTest
    @ValueSource(strings = {"$value / 2", "7.5"})
    void aValueThatIsNotWholeIsAnError(String value) {
        assertThatThrownBy(() -> roll(skadebonus(value), Parameters.empty(), variables("value", 15.0)))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("not a whole number");
    }

    @Test
    void aWholeNumberWithDecimalsIsFine() {
        assertThat(roll(skadebonus("$value / 2"), Parameters.empty(), variables("value", 60.0))).isEqualTo("3d6");
    }

    @Test
    void aValueThatIsNotANumberIsAnError() {
        assertThatThrownBy(() -> roll(skadebonus("'many'"), Parameters.empty(), VariableContext.newInstance()))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("not a number");
        assertThatThrownBy(() -> roll(skadebonus(null), Parameters.from("value:x"), VariableContext.newInstance()))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("not a number");
    }

    @Test
    void aConditionCanPickTheValue() {
        assertThat(roll(skadebonus("$ras == 'orch' ? $STO + 10 : $STO"), Parameters.empty(),
                variables("ras", "orch", "STO", 20.0))).isEqualTo("3d6");
        assertThat(roll(skadebonus("$ras == 'orch' ? $STO + 10 : $STO"), Parameters.empty(),
                variables("ras", "alv", "STO", 20.0))).isEqualTo("d4");
    }
}
