package se.eris.rrpg.remoterpg.generator.engine;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import se.eris.rrpg.remoterpg.generator.TableJson;
import se.eris.rrpg.remoterpg.generator.VariableContext;
import se.eris.rrpg.remoterpg.generator.engine.FormsToRoll.FormToRoll;
import se.eris.rrpg.remoterpg.generator.engine.table.Table;
import se.eris.rrpg.remoterpg.generator.engine.table.TableEvaluation;
import tools.jackson.databind.json.JsonMapper;

import java.util.Arrays;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** The forms that the rows of a roll say to fill in. */
class FormsToRollTests {

    private static Table table(String json) {
        return JsonMapper.builder().build().readValue(json, TableJson.class).toModel();
    }

    private static List<FormToRoll> roll(int max, VariableContext variables, String... tables) {
        FormsToRoll forms = FormsToRoll.upTo(max);
        roll(forms, variables, tables);
        return forms.forms();
    }

    private static String roll(FormsToRoll forms, VariableContext variables, String... tables) {
        return TableEvaluation.fromTables(RollContext.of(new BasicEvaluator(), Parameters.empty(), variables,
                new RollBudget.Output(), forms), Arrays.stream(tables).map(FormsToRollTests::table).toList())
                .roll("t").string();
    }

    private static String row(String count) {
        return """
                {"name": "t", "entries": [{"result": "x", "forms": {"orc.yaml": "%s"}}]}""".formatted(count);
    }

    @Test
    void areCollectedWithTheCountsOfTheRow_inTheOrderWritten() {
        assertThat(roll(100, VariableContext.newInstance(), """
                {"name": "t", "entries": [{"result": "x", "expressions": ["2 + 3"],
                 "forms": {"orc.yaml": "$1", "leader.yaml": 1, "a.yaml": "$1 * 2"}}]}"""))
                .containsExactly(new FormToRoll("t", "orc.yaml", 5), new FormToRoll("t", "leader.yaml", 1),
                        new FormToRoll("t", "a.yaml", 10));
    }

    @Test
    void ofTheTablesRolledAreCollectedToo_inResultsAndExpressions() {
        VariableContext variables = VariableContext.newInstance();
        variables.put("n", 2.0);

        assertThat(roll(100, variables, """
                {"name": "t", "entries": [{"result": "$[a] ${1 + $[b]}", "forms": {"orc.yaml": "1"}}], "subTables": [
                  {"name": "a", "type": "range", "value": "n",
                   "entries": [{"range": "*", "result": "", "forms": {"wolf.yaml": "$n"}}]}]}""", """
                {"name": "b", "entries": [{"weight": 0, "result": "2"},
                  {"fallback": true, "result": "3", "forms": {"bear.yaml": "1"}}]}"""))
                .containsExactlyInAnyOrder(new FormToRoll("t", "orc.yaml", 1), new FormToRoll("a", "wolf.yaml", 2),
                        new FormToRoll("b", "bear.yaml", 1));
    }

    @Test
    void readTheRollsVariables_andTheTablesTheCountRolls() {
        VariableContext variables = VariableContext.newInstance();
        variables.put("n", 3.0);

        assertThat(roll(100, variables, row("$n + $[two]"), """
                {"name": "two", "entries": [{"result": "2"}]}"""))
                .containsExactly(new FormToRoll("t", "orc.yaml", 5));
        assertThatThrownBy(() -> roll(100, VariableContext.newInstance(), row("$n")))
                .isInstanceOf(VariableNotInContextException.class)
                .hasMessage("The table t needs the variable n");
    }

    @Test
    void ofNoneAreLeftOut() {
        assertThat(roll(100, VariableContext.newInstance(), row("0"))).isEmpty();
        assertThat(roll(100, VariableContext.newInstance(), """
                {"name": "t", "entries": []}""")).isEmpty();
    }

    @ParameterizedTest
    @ValueSource(strings = {"1.5", "-1", "'many'", "''"})
    void needAWholeNumberOfAtLeast0(String count) {
        assertThatThrownBy(() -> roll(100, VariableContext.newInstance(), row(count)))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("Table t: the number of the form orc.yaml is ")
                .hasMessageContaining("not a whole number of at least 0");
    }

    @ParameterizedTest
    @CsvSource({"10,true", "11,false", "1000000,false"})
    void areLimited(String count, boolean allowed) {
        if (allowed) {
            assertThat(roll(10, VariableContext.newInstance(), row(count))).hasSize(1);
        } else {
            assertThatThrownBy(() -> roll(10, VariableContext.newInstance(), row(count)))
                    .isInstanceOf(IllegalStateException.class)
                    .hasMessage("Table t: one roll fills in at most 10 forms");
        }
    }

    @Test
    void areLimitedTogether() {
        assertThatThrownBy(() -> roll(10, VariableContext.newInstance(), """
                {"name": "t", "entries": [{"result": "x", "forms": {"a.yaml": "6", "b.yaml": "5"}}]}"""))
                .hasMessage("Table t: one roll fills in at most 10 forms");
    }

    @Test
    void thatAreIgnoredAreNotEvenCounted() {
        FormsToRoll ignored = FormsToRoll.ignored();

        assertThat(roll(ignored, VariableContext.newInstance(), row("$missing + 1000000"))).isEqualTo("x");
        assertThat(ignored.forms()).isEmpty();
    }
}
