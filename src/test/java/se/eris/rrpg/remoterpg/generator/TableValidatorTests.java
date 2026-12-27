package se.eris.rrpg.remoterpg.generator;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;

import tools.jackson.databind.json.JsonMapper;

import java.time.Duration;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;
import static org.junit.jupiter.params.provider.Arguments.argumentSet;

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

    /**
     * Each check of a table, its rows' limits, ranges, fallbacks, expressions and sub-tables, with the errors and
     * warnings it gives, and the values at its limits that give none. The tables are written in JSON with ' for ".
     */
    @Nested
    class Checks {

        private static final JsonMapper JSON = JsonMapper.builder().build();
        private static final String FALLBACK_DOES_NOTHING =
                "t, row 2: a fallback row is never drawn, so its weight, weight mods and limits do nothing";
        private static final String MODIFIERS = "is not =N, *N, *N/M, /N, +N, -N or X";

        private static Arguments table(String name, String json, List<String> errors, List<String> warnings) {
            return argumentSet(name, json, errors, warnings);
        }

        /** A weight table "t" with a row "x" and this row. */
        private static String withRow(String row) {
            return "{'name': 't', 'entries': [{'result': 'x'}, " + row + "]}";
        }

        /** A range table "r" with these rows. */
        private static String range(String... rows) {
            return "{'name': 'r', 'type': 'range', 'entries': [" + String.join(", ", rows) + "]}";
        }

        static Stream<Arguments> checks() {
            List<String> none = List.of();
            return Stream.of(
                    table("a table without a name", "{'entries': [{'result': 'x'}]}", List.of(
                            "The table: a table name may only have letters, digits and _ (underscore will show as"
                                    + " space)"), none),
                    table("a sub-table without a name",
                            "{'name': 't', 'entries': [{'result': 'x'}], 'subTables': [{'entries': "
                                    + "[{'result': 'y'}]}]}",
                            List.of("t > null: a table name may only have letters, digits and _ (underscore will show"
                                    + " as space)"), none),
                    table("two sub-tables of one name", "{'name': 't', 'entries': [{'result': '$[s]'}], 'subTables': "
                                    + "[{'name': 's', 'entries': [{'result': 'y'}]}, {'name': 's', 'entries': "
                                    + "[{'result': 'z'}]}]}",
                            List.of("t: two sub-tables are called s"), none),
                    table("a blank value of a weight table is none",
                            "{'name': 't', 'value': ' ', 'entries': [{'result': 'x'}]}", none, none),
                    table("a weight and limit of 0", withRow("{'result': 'y', 'weight': 0, 'limit': 0}"), none, none),
                    table("a weight of -1", withRow("{'result': 'y', 'weight': -1}"),
                            List.of("t, row 2: the weight cannot be negative"), none),
                    table("a limit of -1", withRow("{'result': 'y', 'limit': -1}"),
                            List.of("t, row 2: the limit cannot be negative"), none),
                    table("shared limits of 0 and more", withRow("{'result': 'y', 'limits': {'a': 0, 'g:b': 2}}"),
                            none, none),
                    table("a shared limit without a name", withRow("{'result': 'y', 'limits': {' ': 1}}"),
                            List.of("t, row 2: limit   needs a name and a number of at least 0"), none),
                    table("a shared limit without a number", withRow("{'result': 'y', 'limits': {'a': null}}"),
                            List.of("t, row 2: limit a needs a name and a number of at least 0"), none),
                    table("a shared limit of -1", withRow("{'result': 'y', 'limits': {'a': -1}}"),
                            List.of("t, row 2: limit a needs a name and a number of at least 0"), none),
                    table("a weight modifier of nothing", withRow("{'result': 'y', 'weightMods': {'race:elf': null}}"),
                            List.of("t, row 2: weight modifier race:elf: null " + MODIFIERS), none),
                    table("a blank expression", withRow("{'result': '$1', 'expressions': [' ']}"),
                            List.of("t, row 2: an expression is empty"), none),
                    table("a result's $0", withRow("{'result': '$0 gp', 'expressions': ['d(6)']}"), none,
                            List.of("t, row 2: there is no expression 0 for $0")),
                    table("a form's count of $0", withRow("{'result': 'y', 'forms': {'orc.yaml': '$0'}}"), none,
                            List.of("t, row 2: the number of the form orc.yaml: there is no expression 0 for $0")),
                    table("ranges at their ends", range("{'range': '*-0', 'result': 'a'}",
                            "{'range': '1-4', 'result': 'b'}", "{'range': '5-*', 'result': 'c'}"), none, none),
                    table("a row without a range", range("{'result': 'a'}"),
                            List.of("r, row 1: the range (none) is not like 1-4, 5-*, *-0 or *"), none),
                    table("a row with a blank range", range("{'range': ' ', 'result': 'a'}"),
                            List.of("r, row 1: the range (none) is not like 1-4, 5-*, *-0 or *"), none),
                    table("a range without its end", range("{'range': '1-', 'result': 'a'}"),
                            List.of("r, row 1: the range 1- is not like 1-4, 5-*, *-0 or *"), none),
                    table("two rows of the rest",
                            range("{'range': '*', 'result': 'a'}", "{'range': ' * ', 'result': 'b'}"),
                            List.of("r, row 2: only one row can have the range *"), none),
                    table("overlapping ranges", range("{'range': '1-4', 'result': 'a'}",
                                    "{'range': ' 3-6 ', 'result': 'b'}"),
                            List.of("r, row 2: the range 3-6 overlaps another row"), none),
                    table("a fallback row with no weight mods or limits",
                            withRow("{'result': 'y', 'fallback': true, 'weightMods': {}, 'limits': {}}"), none, none),
                    table("a fallback row's weight mods",
                            withRow("{'result': 'y', 'fallback': true, 'weightMods': {'race:elf': 'X'}}"), none,
                            List.of(FALLBACK_DOES_NOTHING)),
                    table("a fallback row's limit", withRow("{'result': 'y', 'fallback': true, 'limit': 1}"), none,
                            List.of(FALLBACK_DOES_NOTHING)),
                    table("a fallback row's shared limits",
                            withRow("{'result': 'y', 'fallback': true, 'limits': {'a': 1}}"), none,
                            List.of(FALLBACK_DOES_NOTHING)));
        }

        @ParameterizedTest
        @MethodSource
        void checks(String json, List<String> errors, List<String> warnings) {
            TableValidator.Result checked = validate(JSON.readValue(json.replace('\'', '"'), TableJson.class));

            assertThat(checked.errors()).containsExactlyElementsOf(errors);
            assertThat(checked.warnings()).containsExactlyElementsOf(warnings);
        }
    }

    /** The messages of very many rows with a fault do not grow to many times the table. */
    @Test
    void whatIsWrongWithATableHasABound() {
        TableJson sub = new TableJson("n".repeat(100_000), Collections.nCopies(2_000, null), List.of());
        TableJson table = new TableJson("loot", List.of(), List.of(sub));

        List<String> errors = TableValidator.validate(table, Set.of(), Set.of()).errors();

        assertThat(errors).hasSizeLessThanOrEqualTo(51).last().asString().matches("and \\d+ more");
        assertThat(errors.getFirst()).startsWith("loot > nnn").endsWith("row 1 is null");
        assertThat(String.join("", errors).length()).isLessThan(51 * 501);
    }

    /** A table with so many sub-tables, each within the one before. */
    private static TableJson nested(int levels) {
        TableJson table = new TableJson("t", List.of(row("a")), List.of());
        for (int i = 0; i < levels; i++) {
            table = new TableJson("t", List.of(row("a")), List.of(table));
        }
        return table;
    }

    @Test
    void subTablesMayNestSoDeepAndNoDeeper() {
        assertThat(validate(nested(20)).errors()).isEmpty();
        assertThat(validate(nested(21)).errors()).singleElement().asString().contains("sub-tables may nest at most 20 deep");
    }

    /** What the expressions of a table would roll is worked out so far only, however short they are written. */
    @ParameterizedTest
    @ValueSource(strings = {"${1000d6kh1}", "${d6}"})
    void tooManyExpressionsAreNotAllChecked(String expression) {
        List<String> warnings = validate(weight(row(expression.repeat(50_001)), row("${d(6}"))).warnings();
        assertThat(warnings).singleElement().asString().contains("row 1").contains("not checked, nor what follows");
    }

    @Test
    void theErrorsAloneAreThoseThatKeepTheTableFromUse() {
        TableJson table = weight(row("${d(6}"), new EntryJson(-1, null, "a", null, null, null, null, null, null));
        assertThat(validate(table).warnings()).isNotEmpty();
        assertThat(TableValidator.errors(table, Set.of(), Set.of())).isEqualTo(validate(table).errors()).hasSize(1);
    }

    private static EntryJson modified(String condition) {
        return new EntryJson(1, null, "a", null, Map.of("${" + condition + "}", "*2"), null, null, null, null);
    }

    @ParameterizedTest
    @ValueSource(strings = {"d(6", "1000d6kh2000", "$a > 1 more", "1 +"})
    void aWeightConditionThatIsWrongIsAnError(String condition) {
        assertThat(validate(weight(modified(condition))).errors()).singleElement().asString()
                .contains("the weight condition");
    }

    /** Its variables are not known here, so a division by one of them is not one by zero. */
    @ParameterizedTest
    @ValueSource(strings = {"$a > 1", "6 / $a > 1", " d6 == 6 ",
            // Read without $n, these would ask for endless dice, and compare with what is no number
            "nd(6/($n ?? 2), 6) > 3", "ndh(1, 6/($n ?? 2), 6) > 3", "clamp(1, 0, $a/$b) > 0"})
    void aWeightConditionIsOnlyRead(String condition) {
        assertThat(validate(weight(modified(condition))).errors()).isEmpty();
    }

    /** Rolling what these say would take 620 million dice. */
    @Test
    void theDiceOfWeightConditionsAreNotRolled() {
        EntryJson row = modified("1000d6k" + "+1000d6k".repeat(61));
        TableJson table = weight(Collections.nCopies(10_000, row).toArray(EntryJson[]::new));
        assertTimeoutPreemptively(Duration.ofSeconds(5),
                () -> assertThat(TableValidator.errors(table, Set.of(), Set.of())).isEmpty());
    }

    /** Each quoted whole for each number, this name would be written a hundred thousand times. */
    @Test
    void aLongFormNameIsQuotedShort() {
        EntryJson row = new EntryJson(null, null, "a", null, null, null, null, null, null, null,
                Map.of("f".repeat(1_000_000), "$2".repeat(100_000)));
        List<String> warnings = validate(weight(row)).warnings();
        assertThat(warnings).last().asString().startsWith("and ").endsWith(" more");
        assertThat(warnings.get(1)).contains("there is no expression 2 for $2");
    }

    /** Quoted whole for each empty value, this name would be written a million times. */
    @Test
    void aLongAttributeNameIsQuotedShort() {
        EntryJson row = new EntryJson(null, null, "a",
                Map.of("n".repeat(1_000_000), Collections.nCopies(1_000_000, null)), null, null, null, null, null,
                null, null);
        List<String> errors = assertTimeoutPreemptively(Duration.ofSeconds(5), () -> validate(weight(row)).errors());
        assertThat(errors).hasSize(51).last().isEqualTo("and 999950 more");
        assertThat(errors.getFirst()).hasSizeLessThan(200).endsWith("value 1 is null");
    }
}
