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
import se.eris.rrpg.remoterpg.generator.engine.table.weight.WeightTableEntry;

import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** A range table looks up the variable its value names ({@code value} when it names none). */
class RangeTableValueTests {

    private final BasicEvaluator evaluator = new BasicEvaluator();

    private static RangeTable skadebonus(String value) {
        return skadebonus(value, "${floor($value/10)}d6");
    }

    private static RangeTable skadebonus(String value, String high) {
        return RangeTable.from("skadebonus", value, List.of(
                RangeTableEntry.from("a", IntRange.parse("*-0"), EvaluatableString.from("")),
                RangeTableEntry.from("b", IntRange.parse("1-25"), EvaluatableString.from("d4")),
                RangeTableEntry.from("c", IntRange.parse("26-*"), EvaluatableString.from(high))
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
    void theValueVariableIsLookedUp(int value, String expected) {
        assertThat(roll(skadebonus("value"), Parameters.empty(), variables("value", (double) value)))
                .isEqualTo(expected);
    }

    @Test
    void theTableCanNameAnotherVariable() {
        assertThat(roll(skadebonus("STO", "${floor($STO/10)}d6"), Parameters.empty(), variables("STO", 31.0)))
                .isEqualTo("3d6");
    }

    @ParameterizedTest
    @ValueSource(strings = {"$STO", " STO ", " $STO "})
    void aLeadingDollarAndSpacesAreLeftOut(String value) {
        assertThat(roll(skadebonus(value, "${floor($STO/10)}d6"), Parameters.empty(), variables("STO", 31.0)))
                .isEqualTo("3d6");
    }

    @Test
    void theVariableCanHaveLettersOfAnyLanguage() {
        assertThat(roll(skadebonus("$styrka_å", "${floor($styrka_å/10)}d6"), Parameters.empty(),
                variables("styrka_å", 31.0))).isEqualTo("3d6");
    }

    @Test
    void withoutAValueTheVariableValueIsUsed() {
        assertThat(roll(skadebonus(null), Parameters.empty(), variables("value", 12.0))).isEqualTo("d4");
        assertThat(roll(skadebonus("  "), Parameters.empty(), variables("value", 12.0))).isEqualTo("d4");
    }

    @Test
    void valueIsNotReservedWhenTheTableLooksUpAnotherVariable() {
        RangeTable table = skadebonus("STO", "${$value}");

        assertThat(roll(table, Parameters.empty(), variables("STO", 31.0, "value", "outer"))).isEqualTo("outer");
    }

    @Test
    void theRowSetsNoVariables() {
        VariableContext variables = variables("STO", 31.0);
        roll(skadebonus("STO", "${floor($STO/10)}d6"), Parameters.empty(), variables);

        assertThat(variables.get("value")).isEmpty();
    }

    @Test
    void aValueParameterIsNotAValue() {
        assertThatThrownBy(() -> roll(skadebonus(null), Parameters.from("value:12"), VariableContext.newInstance()))
                .isInstanceOf(VariableNotInContextException.class);
    }

    @Test
    void aMissingVariableIsToldAsSuch() {
        assertThatThrownBy(() -> roll(skadebonus("STO"), Parameters.empty(), VariableContext.newInstance()))
                .isInstanceOf(VariableNotInContextException.class)
                .hasMessage("The table skadebonus needs the variable STO");
    }

    @Test
    void aVariableMissingInATableRolledIsToldWithThatTable() {
        WeightTable strike = WeightTable.from("strike", Set.of(
                WeightTableEntry.from(1, EvaluatableString.from("hits for $[skadebonus]"))));

        assertThatThrownBy(() -> TableEvaluation
                .fromTables(RollContext.of(evaluator, Parameters.empty()), List.of(strike, skadebonus("STO")))
                .roll("strike"))
                .isInstanceOfSatisfying(VariableNotInContextException.class, e -> {
                    assertThat(e.getVariable()).isEqualTo("STO");
                    assertThat(e.getTable()).isEqualTo("skadebonus");
                })
                .hasMessage("The table skadebonus needs the variable STO");
    }

    @ParameterizedTest
    @ValueSource(strings = {"$STO + $STY", "floor($STO / 2)", "7", "$", "S-T"})
    void aValueThatIsNotAVariableNameIsAnErrorWhenRolled(String value) {
        RangeTable table = skadebonus(value);

        assertThatThrownBy(() -> roll(table, Parameters.empty(), variables("STO", 10.0, "STY", 10.0)))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("not a variable name");
    }

    @Test
    void aValueThatIsNotWholeIsAnError() {
        assertThatThrownBy(() -> roll(skadebonus(null), Parameters.empty(), variables("value", 7.5)))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("not a whole number");
    }

    @Test
    void aWholeNumberWithDecimalsIsFine() {
        assertThat(roll(skadebonus(null), Parameters.empty(), variables("value", 30.0))).isEqualTo("3d6");
    }

    @Test
    void aValueThatIsNotANumberIsAnError() {
        assertThatThrownBy(() -> roll(skadebonus(null), Parameters.empty(), variables("value", "x")))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("not a number");
    }

    @ParameterizedTest(name = "[{0}] names {1}")
    @CsvSource(value = {"|value", "'  '|value", "STO|STO", "$STO|STO", "' $s_2 '|s_2"}, delimiter = '|')
    void variableOfReadsTheName(String value, String expected) {
        assertThat(RangeTable.variableOf(value)).isEqualTo(expected);
    }

    @ParameterizedTest
    @ValueSource(strings = {"value", "STO", "s_2", "åsa", "Ö_2"})
    void aVariableName(String name) {
        assertThat(RangeTable.isVariableName(name)).isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "2a", "_a", "$a", "a b", "a+b"})
    void notAVariableName(String name) {
        assertThat(RangeTable.isVariableName(name)).isFalse();
    }
}
