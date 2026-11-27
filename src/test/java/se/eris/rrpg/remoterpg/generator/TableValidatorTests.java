package se.eris.rrpg.remoterpg.generator;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import tools.jackson.databind.json.JsonMapper;

import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

class TableValidatorTests {

    private static EntryJson row(String result, String... expressions) {
        return new EntryJson(null, null, result, null, null, null, expressions.length == 0 ? null : List.of(expressions),
                null, null);
    }

    private static EntryJson rangeRow(String range, String result) {
        return new EntryJson(null, range, result, null, null, null, null, null, null);
    }

    private static TableValidator.Result validate(TableJson table) {
        return TableValidator.validate(table, Set.of("metal"), Set.of("orc.yaml"));
    }

    private static EntryJson fallbackRow(String result, Integer weight) {
        return new EntryJson(weight, null, result, null, null, null, null, null, null, true);
    }

    @Nested
    class Fallbacks {

        @Test
        void aWeightTableHasOneFallbackRow() {
            TableValidator.Result one = validate(weight(row("a"), fallbackRow("none", null)));
            assertThat(one.errors()).isEmpty();
            assertThat(one.warnings()).isEmpty();

            assertThat(validate(weight(fallbackRow("x", null), row("a"), fallbackRow("y", null))).errors())
                    .containsExactly("t: rows 1, 3 are fallback rows; a table has at most one");
        }

        @Test
        void aFallbackRowsWeightDoesNothing() {
            assertThat(validate(weight(row("a"), fallbackRow("none", 3))).warnings()).containsExactly(
                    "t, row 2: a fallback row is never drawn, so its weight, weight mods and limits do nothing");
        }

        @Test
        void aRangeTableHasNoFallbackRow() {
            TableJson table = new TableJson("r", "range", null, null,
                    List.of(rangeRow("1-5", "a"), new EntryJson(null, "*", "b", null, null, null, null, null, null, true)),
                    List.of(), null);
            assertThat(validate(table).errors())
                    .containsExactly("r: a range table has no fallback row; a row with the range * takes the rest");
        }
    }

    @Nested
    class Forms {

        private static TableValidator.Result check(Map<String, String> forms) {
            return validate(weight(new EntryJson(1, null, "x", null, null, null, List.of("d(6)"), null, null, null, forms)));
        }

        @ParameterizedTest
        @ValueSource(strings = {"1", "$1", "nd(2, 6) + 2", "$n + 1", "$[metal] * 2"})
        void aKnownFormWithACountHasNoProblems(String count) {
            TableValidator.Result checked = check(Map.of("orc.yaml", count));

            assertThat(checked.errors()).isEmpty();
            assertThat(checked.warnings()).isEmpty();
        }

        @Test
        void aFormNeedsANameAndACount() {
            assertThat(check(Collections.singletonMap("orc.yaml", null)).errors())
                    .containsExactly("t, row 1: form orc.yaml needs a name and how many of it");
            assertThat(check(Map.of("orc.yaml", " ")).errors()).hasSize(1);
            assertThat(check(Map.of(" ", "1")).errors()).hasSize(1);
        }

        @Test
        void aFormThereIsNoneOfIsWarnedAbout() {
            TableValidator.Result checked = check(Map.of("troll.yaml", "1"));

            assertThat(checked.errors()).isEmpty();
            assertThat(checked.warnings()).containsExactly("t, row 1: no form called troll.yaml");
        }

        @ParameterizedTest
        @ValueSource(strings = {"$2", "d(6", "many", "$[gold]", "$12345678901"})
        void aCountThatCannotBeWorkedOutIsWarnedAbout(String count) {
            assertThat(check(Map.of("orc.yaml", count)).warnings()).hasSize(1).first().asString()
                    .startsWith("t, row 1: the number of the form orc.yaml: ");
        }
    }

    private static TableJson weight(EntryJson... rows) {
        return new TableJson("t", List.of(rows), List.of());
    }

    @Nested
    class Results {

        @ParameterizedTest
        @ValueSource(strings = {"$1 gp", "${1} gp", "$[metal] $1", "${2 * $1} gp", "$$5 and $${x}", "${d(6)} [metal]"})
        void goodResultsHaveNoProblems(String result) {
            TableValidator.Result checked = validate(weight(row(result, "d(6)")));

            assertThat(checked.errors()).isEmpty();
            assertThat(checked.warnings()).isEmpty();
        }

        @ParameterizedTest
        @ValueSource(strings = {"$2", "${$2 + 1}"})
        void aRefWithoutAnExpressionIsAWarning(String result) {
            assertThat(validate(weight(row(result, "d(6)"))).warnings())
                    .containsExactly("t, row 1: there is no expression 2 for $2");
        }

        @Test
        void aRefInTheTablesAttributesIsAWarning() {
            TableJson table = new TableJson("t", null, null, Map.of("note", List.of("costs $1")), List.of(row("x")),
                    List.of(), null);

            assertThat(validate(table).warnings()).containsExactly("t: there is no expression 1 for $1");
        }

        @Test
        void anExpressionRollsATable_aMissingOneOrOneWithMoreThanItsNameIsAWarning() {
            assertThat(validate(weight(row("${7 + $[metal]}"))).warnings()).isEmpty();
            assertThat(validate(weight(row("${7 + $[nothing]}"))).warnings())
                    .containsExactly("t, row 1: ${7 + $[nothing]}: no table called nothing");
            assertThat(validate(weight(row("${$[metal value=1]}"))).warnings()).singleElement().asString()
                    .contains("holds only a table name");
        }

        @Test
        void aRefTooLargeForANumberIsAnError_inAnExpressionAWarning_sayingSo() {
            TableValidator.Result inText = validate(weight(row("$12345678901 gp", "d(6)")));
            TableValidator.Result inExpression = validate(weight(row("${$12345678901 + 1} gp", "d(6)")));

            assertThat(inText.errors())
                    .containsExactly("t, row 1: $12345678901 is too large a number for an expression of the row");
            assertThat(inExpression.errors()).isEmpty();
            assertThat(inExpression.warnings()).containsExactly(
                    "t, row 1: ${$12345678901 + 1}: $12345678901 is too large a number for an expression of the row");
        }

        @Test
        void anUnclosedExpressionIsAnError() {
            assertThat(validate(weight(row("${d(6)"))).errors()).singleElement().asString()
                    .startsWith("t, row 1: ${ is never closed");
        }

        @Test
        void aBadInlineExpressionIsAWarning() {
            assertThat(validate(weight(row("${d(6) +}"))).warnings()).singleElement().asString()
                    .startsWith("t, row 1: ${d(6) +}: ");
        }

        @Test
        void aBadRowExpressionIsAWarning_whenTheTableIsSavedRatherThanRolled() {
            assertThat(validate(weight(row("$1 gp", "d(6"))).warnings()).singleElement().asString()
                    .startsWith("t, row 1: expression 1: ");
            assertThat(validate(weight(row("$1 gp", "d(6) * $STO"))).warnings()).isEmpty();
        }

        @Test
        void inlineExpressionsMayUseVariablesThatAreSetLater() {
            assertThat(validate(weight(row("${$STO > 10 ? 'stark' : 'svag'}"))).warnings()).isEmpty();
        }

        @Test
        void aRollOnAnUnknownTableIsAWarningAndPlainBracketsAreText() {
            assertThat(validate(weight(row("$[gold] [silver]"))).warnings())
                    .containsExactly("t, row 1: no table called gold");
        }
    }

    @Nested
    class WeightConditions {

        private static TableJson withMod(String key, String value) {
            return weight(new EntryJson(null, null, "x", null, Map.of(key, value), null, null, null, null));
        }

        @ParameterizedTest
        @ValueSource(strings = {"${$sty < 7}", "${$sty * 2 < 31}", "${$ras == 'orch' && $sty > 10}", "race:elf"})
        void goodModsHaveNoProblems(String key) {
            TableValidator.Result checked = validate(withMod(key, "X"));

            assertThat(checked.errors()).isEmpty();
            assertThat(checked.warnings()).isEmpty();
        }

        @Test
        void aBadConditionIsAnError() {
            assertThat(validate(withMod("${$sty <}", "X")).errors()).singleElement().asString()
                    .startsWith("t, row 1: the weight condition ${$sty <}: ");
        }

        @Test
        void anEmptyConditionIsAnError() {
            assertThat(validate(withMod("${ }", "X")).errors())
                    .containsExactly("t, row 1: the weight condition ${ } is empty");
        }

        @Test
        void aBadModifierIsStillAnError() {
            assertThat(validate(withMod("${$sty < 7}", "%3")).errors())
                    .containsExactly("t, row 1: weight modifier ${$sty < 7}: %3 is not =N, *N, *N/M, /N, +N, -N or X");
        }
    }

    @Nested
    class RangeValue {

        private static TableJson range(String value) {
            return new TableJson("r", "range", null, null, List.of(rangeRow("1-5", "a"), rangeRow("*", "b")),
                    List.of(), value);
        }

        @ParameterizedTest
        @ValueSource(strings = {"value", "STO", "$value", " $STO ", "  ", "åsa", "$Ö_2"})
        void aVariableNameHasNoProblems(String value) {
            TableValidator.Result checked = validate(range(value));

            assertThat(checked.errors()).isEmpty();
            assertThat(checked.warnings()).isEmpty();
        }

        @Test
        void noValueHasNoProblems() {
            assertThat(validate(range(null)).errors()).isEmpty();
        }

        @ParameterizedTest
        @ValueSource(strings = {"$STO + $STY", "$ras == 'orch' ? 1 : 2", "floor($STO / 2)", "7", "$value +"})
        void anExpressionIsAnError(String value) {
            assertThat(validate(range(value)).errors()).singleElement().asString()
                    .startsWith("r: the value %s is not a variable name".formatted(value));
        }

        @Test
        void onlyARangeTableUsesAValue() {
            TableJson table = new TableJson("t", null, null, null, List.of(row("x")), List.of(), "$value");

            assertThat(validate(table).warnings()).containsExactly("t: only a range table uses a value");
        }

        @Test
        void anUnknownTypeIsStillAnError() {
            TableJson table = new TableJson("t", "dice", null, null, List.of(row("x")), List.of(), null);

            assertThat(validate(table).errors()).containsExactly("t: the type is weight or range, not dice");
        }
    }

    /** A null in the JSON, where a row, sub-table, parameter or attribute value belongs, is an error that says where. */
    @Nested
    class Nulls {

        private static final JsonMapper JSON = JsonMapper.builder().build();

        private TableValidator.Result validateJson(String table) {
            return validate(JSON.readValue(table, TableJson.class));
        }

        @Test
        void aNullRowParameterIsAnError() {
            assertThat(validateJson("""
                    {"name": "t", "entries": [{"result": "x", "parameters": ["big", null]}]}
                    """).errors()).containsExactly("t, row 1: parameter 2 is null");
        }

        @Test
        void aNullTableParameterIsAnError() {
            assertThat(validateJson("""
                    {"name": "t", "parameters": [null], "entries": [{"result": "x"}]}
                    """).errors()).containsExactly("t: parameter 1 is null");
        }

        @Test
        void aNullAttributeValueIsAnError_inARowAndInTheTable() {
            assertThat(validateJson("""
                    {"name": "t", "attributes": {"a": ["x", null]}, "entries": [{"result": "x", "attributes": {"b": [null]}}]}
                    """).errors()).containsExactly("t: attribute a, value 2 is null", "t, row 1: attribute b, value 1 is null");
        }

        @Test
        void aNullAttributeIsAnError_inARowAndInTheTable() {
            assertThat(validateJson("""
                    {"name": "t", "attributes": {"a": null}, "entries": [{"result": "x", "attributes": {"b": null}}]}
                    """).errors()).containsExactly("t: attribute a is null", "t, row 1: attribute b is null");
        }

        @Test
        void aNullExpressionIsAnError() {
            assertThat(validateJson("""
                    {"name": "t", "entries": [{"result": "$1", "expressions": [null]}]}
                    """).errors()).containsExactly("t, row 1: an expression is empty");
        }

        @Test
        void aNullRowIsAnError_inAWeightAndARangeTable() {
            assertThat(validateJson("""
                    {"name": "t", "entries": [{"result": "x"}, null]}
                    """).errors()).containsExactly("t, row 2 is null");
            assertThat(validateJson("""
                    {"name": "t", "type": "range", "entries": [null, {"range": "1-6", "result": "x"}]}
                    """).errors()).containsExactly("t, row 1 is null");
        }

        @Test
        void aNullSubTableIsAnError() {
            assertThat(validateJson("""
                    {"name": "t", "entries": [{"result": "x"}], "subTables": [null, {"name": "s", "entries": [{"result": "y"}]}]}
                    """).errors()).containsExactly("t: sub-table 1 is null");
        }

        @Test
        void tableNamesAreStoredAlsoWithANullSubTable() {
            TableJson table = JSON.readValue("""
                    {"name": "a t", "subTables": [null]}
                    """, TableJson.class);

            assertThat(table.withTableNames().name()).isEqualTo("a_t");
            assertThat(table.withTableNames().subTables()).containsExactly((TableJson) null);
        }
    }
}
