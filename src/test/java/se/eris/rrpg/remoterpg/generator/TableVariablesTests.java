package se.eris.rrpg.remoterpg.generator;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import se.eris.rrpg.remoterpg.generator.TableVariables.Variable;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;

/** The variables a table reads when it is rolled, to be told before rolling it. */
class TableVariablesTests {

    private static final Path DRAKAR = Path.of("src", "test", "resources", "data", "Drakar & Demoner", "tables");

    private static EntryJson row(String result, String... expressions) {
        return new EntryJson(null, null, result, null, null, null, List.of(expressions), null, null);
    }

    private static EntryJson range(String range, String result, String... expressions) {
        return new EntryJson(null, range, result, null, null, null, List.of(expressions), null, null);
    }

    private static EntryJson conditional(String condition) {
        return new EntryJson(0, null, "x", null, Map.of(condition, "=1"), null, null, null, null);
    }

    private static TableJson weights(String name, EntryJson... rows) {
        return new TableJson(name, List.of(rows), List.of());
    }

    private static TableJson ranges(String name, String value, EntryJson... rows) {
        return new TableJson(name, TableJson.TYPE_RANGE, null, null, List.of(rows), List.of(), value);
    }

    private static TableJson with(TableJson table, TableJson... subTables) {
        return new TableJson(table.name(), table.type(), null, null, table.entries(), Arrays.asList(subTables),
                table.value());
    }

    private static Variable required(String name) {
        return new Variable(name, true, false);
    }

    private static Variable optional(String name) {
        return new Variable(name, false, false);
    }

    private static Variable text(String name) {
        return new Variable(name, false, true);
    }

    /** The variables of the first table, in a project of them all. */
    private static List<Variable> of(TableJson... tables) {
        Map<String, TableJson> project = Arrays.stream(tables)
                .collect(Collectors.toMap(TableJson::name, Function.identity()));
        return TableVariables.of(tables[0].name(), project::get);
    }

    /** Looked for one by one, these would be compared two billion times. */
    @Test
    void theSubTablesOfAWideTableAreFoundByName() {
        TableJson[] subs = IntStream.range(0, 50_000).mapToObj(i -> weights("s" + i, row("$[s" + (i + 1) + "] ${$v}")))
                .toArray(TableJson[]::new);
        TableJson wide = with(weights("wide", row("$[s49999]".repeat(40_000))), subs);
        assertTimeoutPreemptively(Duration.ofSeconds(5), () -> assertThat(of(wide)).extracting(Variable::name)
                .containsExactly("v"));
    }

    @Nested
    class ARangeTable {

        @ParameterizedTest(name = "value {0} needs {1}")
        @CsvSource({",value", "'',value", "$value,value", "STO,STO", "$STO,STO", "styrka_å,styrka_å"})
        void needsTheVariableItLooksUp(String value, String expected) {
            assertThat(of(ranges("t", value, range("*", "x")))).containsExactly(required(expected));
        }

        @Test
        void thatNamesNoVariableNeedsNone() {
            assertThat(of(ranges("t", "$STO + 1", range("*", "x")))).isEmpty();
        }

        @Test
        void listsWhatItNeedsFirst() {
            assertThat(of(ranges("t", "value", range("*", "${$a + $value + $b}"))))
                    .containsExactly(required("value"), optional("a"), optional("b"));
        }

        @Test
        void ignoresWeightModsItDoesNotUse() {
            EntryJson row = new EntryJson(null, "*", "x", null, Map.of("${$a}", "X"), null, null, null, null);

            assertThat(of(ranges("t", null, row))).containsExactly(required("value"));
        }

        @Test
        void rolledByAnotherTableIsNeededByThatRowOnly() {
            assertThat(of(weights("t", row("$[r]"), row("nothing")), ranges("r", null, range("*", "x"))))
                    .containsExactly(optional("value"));
        }
    }

    @Nested
    class ARow {

        @Test
        void readsInItsResultExpressionsAttributesAndConditions() {
            EntryJson row = new EntryJson(1, null, "${$a}", Map.of("k", List.of("v ${$b}")),
                    Map.of("${$c < 13}", "X", "ras:alv", "*2"), null, List.of("$d + 1"), null, null);

            assertThat(of(weights("t", row)))
                    .containsExactly(optional("a"), optional("b"), optional("c"), optional("d"));
        }

        @Test
        void readsInTheCountsOfItsForms() {
            EntryJson row = new EntryJson(1, null, "x", null, null, null, null, null, null, null,
                    Map.of("orc.yaml", "$n + $[more]"));

            assertThat(of(weights("t", row), weights("more", row("${$m}"))))
                    .containsExactly(optional("m"), optional("n"));
        }

        @Test
        void readsNothingInPlainText() {
            assertThat(of(weights("t", row("costs $a, $$b and $1", "d(6)")))).isEmpty();
        }

        @Test
        void doesNotNeedWhatItSets() {
            assertThat(of(weights("t", row("$1 ${$x}", "x=d(6) + $y")))).containsExactly(optional("y"));
            assertThat(of(ranges("t", null, range("1", "$1 ${$x}", "x=d(6)"), range("2", "${$x}"))))
                    .containsExactly(required("value"), optional("x"));
        }

        @Test
        void ofAWeightTableSetsVariablesForTheTablesItRolls() {
            assertThat(of(weights("t", row("$[r]", "value=d(6)")), ranges("r", null, range("*", "${$value}"))))
                    .isEmpty();
        }

        @Test
        void comparesWithoutSetting() {
            assertThat(of(weights("t", row("", "x == 1 ? $x : $y")))).containsExactly(optional("x"), optional("y"));
        }

        @ParameterizedTest
        @ValueSource(strings = {"$ras == 'Alv'", "$ras!='Alv'", "'Alv' == $ras", "\"Alv\" != $ras", "$ras ?? 'Människa'",
                "$ras == 'it\\'s $x'", "$ras + 1 + ($ras == \"\")"})
        void readsAVariableComparedWithATextAsText(String expression) {
            assertThat(of(weights("t", row("${" + expression + "}")))).containsExactly(text("ras"));
        }

        @ParameterizedTest
        @ValueSource(strings = {"$ras ?? 0", "$ras == 1 ? 'a' : 'b'", "'a' + $ras", "$ras > 1"})
        void readsOthersAsNumbers(String expression) {
            assertThat(of(weights("t", row("${" + expression + "}")))).containsExactly(optional("ras"));
        }

        @Test
        void tellsTheVariablesOfOneExpressionApart() {
            assertThat(of(weights("t", conditional("${'x' == $a && $b < 2 && $c == 'y'}"))))
                    .containsExactly(text("a"), optional("b"), text("c"));
        }
    }

    @Nested
    class ATableRolled {

        @Test
        void isASubTableBeforeOneOfTheProject() {
            TableJson table = with(weights("t", row("$[s]")), weights("s", row("${$inner}")));

            assertThat(of(table, weights("s", row("${$outer}")))).containsExactly(optional("inner"));
        }

        @Test
        void isOneAroundItBeforeOneOfTheProject() {
            TableJson table = with(weights("t", row("$[a]")),
                    weights("a", row("$[b]")), weights("b", row("${$around}")));

            assertThat(of(table, weights("b", row("${$project}")))).containsExactly(optional("around"));
        }

        @Test
        void ofTheProjectDoesNotSeeTheSubTablesOfTheOneRollingIt() {
            TableJson table = with(weights("t", row("$[p]")), weights("s", row("${$inner}")));

            assertThat(of(table, weights("p", row("$[s]")), weights("s", row("${$outer}"))))
                    .containsExactly(optional("outer"));
        }

        @Test
        void inAnExpressionCounts() {
            assertThat(of(weights("t", row("${7 + $[ s ]} $1", "text($[u])")),
                    weights("s", row("${$a}")), weights("u", row("${$b}"))))
                    .containsExactly(optional("a"), optional("b"));
        }

        @Test
        void inAnAttributeCountsOnlyInAnExpression() {
            EntryJson row = new EntryJson(1, null, "", Map.of("k", List.of("$[s]", "${$[u]}")), null, null, null, null,
                    null);

            assertThat(of(weights("t", row), weights("s", row("${$a}")), weights("u", row("${$b}"))))
                    .containsExactly(optional("b"));
        }

        @Test
        void mayRollItself() {
            assertThat(of(weights("t", row("$[u]")), weights("u", row("$[t] $[u] ${$a}"))))
                    .containsExactly(optional("a"));
        }

        @Test
        void thatIsMissingIsPassedOver() {
            assertThat(of(weights("t", row("$[gone] ${$a}")))).containsExactly(optional("a"));
            assertThat(TableVariables.of("gone", _ -> null)).isEmpty();
        }

        @Test
        void isAskedForOnce() {
            List<String> asked = new ArrayList<>();
            TableVariables.of("t", name -> {
                asked.add(name);
                return name.equals("gone") ? null : weights(name, row("$[t] $[gone] $[u]"), row("$[gone] $[u]"));
            });

            assertThat(asked).containsExactlyInAnyOrder("t", "gone", "u");
        }
    }

    @Test
    void whatCannotBeReadIsPassedOver() {
        Map<String, List<String>> noValues = Collections.singletonMap("k", null);
        EntryJson row = new EntryJson(1, null, "${$a", noValues, null, null, Arrays.asList(null, "", "'open $x", "$b"),
                null, null);
        EntryJson nullValue = new EntryJson(1, null, null, Map.of("k", Collections.singletonList(null)), null, null,
                null, null, null);

        assertThat(of(with(weights("t", row, nullValue, row("${$c}")), (TableJson) null)))
                .contains(optional("b"), optional("c"));
        assertThat(of(new TableJson("t", Collections.singletonList(null), List.of()))).isEmpty();
    }

    @Test
    void aLongTextIsLookedThrough() {
        assertThat(of(weights("t", row("", "'" + "a\\'".repeat(100_000) + "' == $a")))).containsExactly(text("a"));
    }

    @ParameterizedTest(name = "{0} reads {1}")
    @CsvSource({"förflyttning,'value! ras\"'", "skadebonus,value!", "närstridsvapen,sty", "kastvapen,''"})
    void theBundledTables(String name, String expected) throws IOException {
        TableJson table = JsonMapper.builder().build()
                .readValue(Files.readString(DRAKAR.resolve(name + ".json")), TableJson.File.class).table();

        assertThat(of(table).stream().map(v -> v.name() + (v.required() ? "!" : "") + (v.text() ? "\"" : ""))
                .collect(Collectors.joining(" "))).isEqualTo(expected);
    }

    /** Looked for from every quote to the end, these would take minutes. */
    @ParameterizedTest
    @ValueSource(strings = {"'", "\""})
    void quotesThatNeverEndAreReadOnce(String quote) {
        TableJson table = weights("t", row("a", "$level + " + (quote + "\\").repeat(300_000)));
        assertTimeoutPreemptively(Duration.ofSeconds(5), () -> assertThat(TableVariables.of("t", _ -> table))
                .extracting(Variable::name).containsExactly("level"));
    }
}
