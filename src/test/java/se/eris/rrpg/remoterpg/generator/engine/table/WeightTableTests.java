package se.eris.rrpg.remoterpg.generator.engine.table;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import se.eris.rrpg.remoterpg.generator.engine.Attributes;
import se.eris.rrpg.remoterpg.generator.engine.BasicEvaluator;
import se.eris.rrpg.remoterpg.generator.engine.DiceExpression;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatableString;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatedTableEntry;
import se.eris.rrpg.remoterpg.generator.engine.Evaluator;
import se.eris.rrpg.remoterpg.generator.engine.Expressions;
import se.eris.rrpg.remoterpg.generator.engine.Limits;
import se.eris.rrpg.remoterpg.generator.engine.MissingTableException;
import se.eris.rrpg.remoterpg.generator.engine.Parameter;
import se.eris.rrpg.remoterpg.generator.engine.Parameters;
import se.eris.rrpg.remoterpg.generator.engine.RollBudget;
import se.eris.rrpg.remoterpg.generator.engine.RollContext;
import se.eris.rrpg.remoterpg.generator.engine.RollResult;
import se.eris.rrpg.remoterpg.generator.VariableContext;
import se.eris.rrpg.remoterpg.generator.engine.TableDepthException;
import se.eris.rrpg.remoterpg.generator.engine.table.weight.WeightRows;
import se.eris.rrpg.remoterpg.generator.engine.table.weight.WeightTableEntry;
import se.eris.rrpg.remoterpg.generator.engine.WeightMods;

import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;

/** The table engine ported from the magic-item project. */
class WeightTableTests {

    private final BasicEvaluator random = new BasicEvaluator();

    @Test
    void weightsAddingUpToMoreThanAnIntCanHoldAreAClearError() {
        WeightTable huge = WeightTable.from("huge", List.of(
                WeightRows.from(1_500_000_000, new EvaluatableString("a")),
                WeightRows.from(1_500_000_000, new EvaluatableString("b"))));

        assertThatThrownBy(() -> huge.roll(RollContext.of(random, Parameters.from())))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("add up to more than");
    }

    @Test
    void rollingAMissingTableFails() {
        TableEvaluation context = TableEvaluation.fromTables(RollContext.of(random, Parameters.from()), List.of(WeightTable.from("weapon", Set.of(
                        WeightRows.from(1, new EvaluatableString("sword"), Attributes.empty()),
                        WeightRows.from(1, new EvaluatableString("$[color] staff"), Attributes.empty())))));

        assertThatThrownBy(() -> context.roll("none")).isInstanceOf(MissingTableException.class);
    }

    @Test
    void subTablesCannotBeRolledFromOutside() {
        WeightTable color = WeightTable.from("color", Set.of(WeightRows.from(1, new EvaluatableString("red"))));
        TableEvaluation context = TableEvaluation.fromTables(RollContext.of(random, Parameters.from()), List.of(WeightTable.from("weapon", Set.of(WeightRows.from(1, new EvaluatableString("$[color] staff"))),
                        List.of(color))));

        assertThatThrownBy(() -> context.roll("color")).isInstanceOf(MissingTableException.class);
    }

    @Test
    void aSubTableGoesBeforeATableOfTheSameName() {
        WeightTable swordColor = WeightTable.from("color", Set.of(
                WeightRows.from(1, new EvaluatableString("black steel $[decoration]")),
                WeightRows.from(1, new EvaluatableString("grey steel $[decoration]"))));
        WeightTable color = WeightTable.from("color", Set.of(
                WeightRows.from(1, new EvaluatableString("red")),
                WeightRows.from(1, new EvaluatableString("blue"))));
        WeightTable decoration = WeightTable.from("decoration", Set.of(
                WeightRows.from(1, new EvaluatableString("with gems")),
                WeightRows.from(1, new EvaluatableString("with runes"))));
        TableEvaluation context = TableEvaluation.fromTables(RollContext.of(random, Parameters.from()), List.of(WeightTable.from("sword", Set.of(WeightRows.from(1, new EvaluatableString("$[color] sword"))),
                        List.of(swordColor)), color, decoration));

        assertThat(context.roll("sword").string()).contains("steel with ");
        assertThat(context.roll("color").string()).doesNotContain("steel");
    }

    @Test
    void aRowsExpressionRollsASubTable_aNumberAsANumber_withItsAttributes() {
        WeightTable bonus = WeightTable.from("bonus", Set.of(
                WeightRows.from(1, new EvaluatableString("2"), Attributes.from("why", "elf"))));
        WeightTable move = WeightTable.from("move", Set.of(WeightRows.from(1,
                new EvaluatableString("${7 + $[bonus]} m"), Attributes.from("kind", "walk"))), List.of(bonus));

        RollResult result = TableEvaluation.fromTables(RollContext.of(random, Parameters.from()), List.of(move))
                .roll("move");

        assertThat(result.string()).isEqualTo("9 m");
        assertThat(result.getAttribute("kind")).containsExactly("walk");
        assertThat(result.getAttribute("why")).containsExactly("elf");
    }

    @Test
    void theTablesOfARowsExpressionBringTheirAttributesAfterTheRows_inTheOrderRolled() {
        WeightTable first = WeightTable.from("first", Set.of(WeightRows.from(1, new EvaluatableString("1"),
                Attributes.from(Map.of("why", List.of("first"), "size", List.of("small"))))));
        WeightTable second = WeightTable.from("second", Set.of(
                WeightRows.from(1, new EvaluatableString("2"), Attributes.from("why", "second", "again"))));
        WeightTable sum = WeightTable.from("sum", Set.of(WeightRows.from(1,
                new EvaluatableString("${$[first] + $[second] + $[first]}"), Attributes.from("why", "row"))),
                List.of(first, second));

        RollResult result = TableEvaluation.fromTables(RollContext.of(random, Parameters.from()), List.of(sum))
                .roll("sum");

        assertThat(result.string()).isEqualTo("4");
        assertThat(result.attributes().attributes()).containsOnlyKeys("why", "size");
        assertThat(result.getAttribute("why")).containsExactly("row", "first", "second", "again", "first");
        assertThat(result.getAttribute("size")).containsExactly("small", "small");
    }

    @Test
    void aRowsExpressionRollsAProjectTable_butNamesOnlyATable() {
        WeightTable three = WeightTable.from("three", Set.of(WeightRows.from(1, new EvaluatableString("3"))));
        WeightTable sum = WeightTable.from("sum", Set.of(
                WeightRows.from(1, new EvaluatableString("${$[three] * 2}"))));
        WeightTable withValue = WeightTable.from("with_value", Set.of(
                WeightRows.from(1, new EvaluatableString("${$[three value=1]}"))));
        WeightTable missing = WeightTable.from("missing", Set.of(
                WeightRows.from(1, new EvaluatableString("${1 + $[nothing]}"))));
        TableEvaluation context = TableEvaluation.fromTables(RollContext.of(random, Parameters.from()),
                List.of(three, sum, withValue, missing));

        assertThat(context.roll("sum").string()).isEqualTo("6");
        assertThatThrownBy(() -> context.roll("with_value")).hasMessageContaining("holds only a table name");
        assertThatThrownBy(() -> context.roll("missing")).hasMessageContaining("Missing referred table [nothing]");
    }

    /** Each table rolled inside an expression counts several levels of nesting: this ends well before 100 tables. */
    @Test
    void aTableThatRollsItselfInItsExpressionEndsInANestingError() {
        WeightTable loop = WeightTable.from("loop", Set.of(
                WeightRows.from(1, new EvaluatableString("${1 + $[loop]}"))));

        assertThatThrownBy(() -> TableEvaluation.fromTables(RollContext.of(random, Parameters.from()), List.of(loop))
                .roll("loop")).isInstanceOf(IllegalArgumentException.class)
                .hasMessage("Nested too deep in expression [1 + $[loop]]");
    }

    /**
     * A table that rolls itself inside nested parentheses: a clear error, not a stack overflow (a 500), even on a
     * thread with a 1 MB stack (the JVM's default on x64 Linux).
     */
    @ParameterizedTest
    @ValueSource(ints = {0, 1, 2, 3, 5, 20, 60, 240})
    void aTableThatRollsItselfInsideNestedParenthesesEndsInATableError(int parentheses) throws InterruptedException {
        String expression = "(".repeat(parentheses) + "1 + $[loop]" + ")".repeat(parentheses);
        WeightTable loop = WeightTable.from("loop", Set.of(
                WeightRows.from(1, new EvaluatableString("${" + expression + "}"))));
        TableEvaluation tables = TableEvaluation.fromTables(RollContext.of(random, Parameters.from()), List.of(loop));
        Throwable[] thrown = new Throwable[1];

        Thread roller = new Thread(null, () -> thrown[0] = catchThrowable(() -> tables.roll("loop")), "roller",
                1L << 20);
        roller.start();
        roller.join();

        assertThat(thrown[0]).isInstanceOfAny(IllegalArgumentException.class, IllegalStateException.class)
                .hasMessageFindingMatch("Nested too deep|Table depth more than");
    }

    @Test
    void attributesAreCollectedAlongTheTables() {
        WeightTable item = WeightTable.from("colored_item", Set.of(
                WeightRows.from(1, new EvaluatableString("$[shininess] red ball"), Attributes.from("color", "red"))));
        WeightTable shininess = WeightTable.from("shininess", Set.of(
                WeightRows.from(1, new EvaluatableString("shiny"), Attributes.from("shininess", "shiny"))));

        RollResult result = TableEvaluation.fromTables(RollContext.of(random, Parameters.from()), List.of(item, shininess))
                .roll("colored_item");

        assertThat(result.string()).isEqualTo("shiny red ball");
        assertThat(result.getAttribute("color")).containsExactly("red");
        assertThat(result.getAttribute("shininess")).containsExactly("shiny");
    }

    @Test
    void parametersChangeTheWeights() {
        WeightTable metal = WeightTable.from("metal", List.of(
                WeightRows.from(1, new EvaluatableString("mithril"), Attributes.empty(),
                        WeightMods.from(Map.of("race:orc", "=0", "race:human", "-1"))),
                WeightRows.from(100, new EvaluatableString("iron"), Attributes.empty(),
                        WeightMods.from(Map.of("race:elf", "=0"))),
                WeightRows.from(0, new EvaluatableString("bronze"), Attributes.empty(),
                        WeightMods.from(Map.of("race:human", "+1")))));

        assertThat(TableEvaluation.fromTables(RollContext.of(random, Parameters.from("race:elf")), List.of(metal)).roll("metal").string())
                .isEqualTo("mithril");
        assertThat(TableEvaluation.fromTables(RollContext.of(random, Parameters.from("race:orc")), List.of(metal)).roll("metal").string())
                .isIn("iron");
    }

    @Test
    void aTableSetsItsParametersBeforeItsRowIsPickedAndAddsItsAttributes() {
        WeightTable weapon = WeightTable.from("weapon", List.of(
                WeightRows.from(1, new EvaluatableString("$[metal] sword"), Attributes.from("kind", "sword"))),
                Set.of(), Parameters.parse(List.of("race:elf")), Attributes.from("type", "weapon"));
        WeightTable metal = WeightTable.from("metal", List.of(
                WeightRows.from(1_000_000, new EvaluatableString("iron"), Attributes.empty(),
                        WeightMods.from(Map.of("race:elf", "=0"))),
                WeightRows.from(1, new EvaluatableString("mithril"), Attributes.from("type", "precious"))));
        WeightTable elvish = WeightTable.from("elvish", List.of(
                WeightRows.from(1_000_000, new EvaluatableString("plain"), Attributes.empty(),
                        WeightMods.from(Map.of("race:elf", "=0"))),
                WeightRows.from(1, new EvaluatableString("elvish"))),
                Set.of(), Parameters.parse(List.of("race:elf")), Attributes.empty());

        RollResult result = TableEvaluation.fromTables(RollContext.of(random, Parameters.empty()), List.of(weapon, metal)).roll("weapon");

        assertThat(result.string()).isEqualTo("mithril sword");
        assertThat(result.getAttribute("type")).containsExactly("precious", "weapon");
        assertThat(result.getAttribute("kind")).containsExactly("sword");
        assertThat(TableEvaluation.fromTables(RollContext.of(random, Parameters.empty()), List.of(elvish)).roll("elvish").string())
                .isEqualTo("elvish");
    }

    @Test
    void aTableWithoutPossibleRowsGivesAFailure() {
        WeightTable metal = WeightTable.from("metal", Set.of(WeightRows.from(0, new EvaluatableString("bronze"))));

        RollResult result = TableEvaluation.fromTables(RollContext.of(random, Parameters.from()), List.of(metal)).roll("metal");

        assertThat(result.string()).isEmpty();
        assertThat(result.getAttribute(EvaluatedTableEntry.FAILURE))
                .containsExactly("No possible result from table [metal]");
    }

    /** A table read from its JSON, as uploaded. */
    private static Table table(String json) {
        return tools.jackson.databind.json.JsonMapper.builder().build()
                .readValue(json, se.eris.rrpg.remoterpg.generator.TableJson.class).toModel();
    }

    @Test
    void aFallbackRowComesUpWhenTheOtherRowsWeighNothing_byTheirWeightMods() {
        Table race = table("""
                {"name": "race", "entries": [
                  {"weight": 0, "result": "1", "weightMods": {"race:elf": "=1"}},
                  {"fallback": true, "result": "0"}]}""");

        assertThat(TableEvaluation.fromTables(RollContext.of(random, Parameters.from("race:elf")), List.of(race))
                .roll("race").string()).isEqualTo("1");
        assertThat(TableEvaluation.fromTables(RollContext.of(random, Parameters.empty()), List.of(race))
                .roll("race").string()).isEqualTo("0");
    }

    @Test
    void aFallbackRowComesUpWhenTheOtherRowsAreUsedUp_andNeverWhileTheyWeighSomething() {
        Table loot = table("""
                {"name": "loot", "entries": [{"result": "$[coin] $[coin] $[coin]"}], "subTables": [
                  {"name": "coin", "entries": [{"result": "gold", "limit": 1}, {"fallback": true, "result": "none"}]}]}""");
        Table pick = table("""
                {"name": "pick", "entries": [{"result": "a"}, {"result": "b"}, {"fallback": true, "result": "c"}]}""");

        assertThat(TableEvaluation.fromTables(RollContext.of(random, Parameters.empty()), List.of(loot))
                .roll("loot").string()).isEqualTo("gold none none");
        TableEvaluation picks = TableEvaluation.fromTables(RollContext.of(random, Parameters.empty()), List.of(pick));
        for (int i = 0; i < 200; i++) {
            assertThat(picks.roll("pick").string()).isIn("a", "b");
        }
    }

    @Test
    void aTableOfOnlyAFallbackRowGivesIt_withoutRolling() {
        Table only = table("""
                {"name": "only", "entries": [{"fallback": true, "result": "${$x + 1}", "attributes": {"k": ["v"]}}]}""");
        VariableContext variables = VariableContext.newInstance();
        variables.put("x", 2.0);
        Evaluator noDice = new Evaluator() {
            @Override
            public int random(int range) {
                throw new AssertionError("rolled a die");
            }

            @Override
            public String evalExpression(String expression, VariableContext vars) {
                return random.evalExpression(expression, vars);
            }
        };

        RollResult result = TableEvaluation.fromTables(RollContext.of(noDice, Parameters.empty(), variables),
                List.of(only)).roll("only");

        assertThat(result.string()).isEqualTo("3");
        assertThat(result.getAttribute("k")).containsExactly("v");
    }

    @Test
    void entriesReadTheRollsVariables() {
        WeightTable strength = WeightTable.from("strength", Set.of(WeightRows.from(1,
                new EvaluatableString("STO $1, ${$STO > 10 ? 'stark' : 'svag'}"),
                Attributes.from(Map.of("bonus", List.of("${$STO / 2}"))), WeightMods.empty(), Set.of(),
                Expressions.from("$STO * 2"), Limits.empty())));
        VariableContext variables = VariableContext.newInstance();
        variables.put("STO", 12.0);

        RollResult result = TableEvaluation.fromTables(RollContext.of(random, Parameters.empty(), variables),
                List.of(strength)).roll("strength");

        assertThat(result.string()).isEqualTo("STO 24, stark");
        assertThat(result.getAttribute("bonus")).containsExactly("6");
    }

    @Test
    void subTablesAndLaterRollsShareTheVariablesOfOneRoll() {
        WeightTable setter = WeightTable.from("setter", Set.of(WeightRows.from(1,
                new EvaluatableString("set"), Attributes.empty(), WeightMods.empty(), Set.of(),
                Expressions.from("n=$n + 1"), Limits.empty())));
        WeightTable reader = WeightTable.from("reader", Set.of(WeightRows.from(1,
                new EvaluatableString("${$n}"))));
        WeightTable outer = WeightTable.from("outer", Set.of(WeightRows.from(1,
                new EvaluatableString("$[setter] $[reader] $[sub]"))), List.of(WeightTable.from("sub",
                Set.of(WeightRows.from(1, new EvaluatableString("${$n * 10}"))))));
        VariableContext variables = VariableContext.newInstance();
        variables.put("n", 1.0);

        assertThat(TableEvaluation.fromTables(RollContext.of(random, Parameters.empty(), variables),
                List.of(outer, setter, reader)).roll("outer").string()).isEqualTo("set 2 20");
    }

    @Test
    void weightConditionsReadTheRollsVariables() {
        WeightTable weapons = WeightTable.from("weapons", List.of(
                WeightRows.from(1, new EvaluatableString("dolk"), Attributes.empty(),
                        WeightMods.from(Map.of("${$sty < 1}", "X"))),
                WeightRows.from(1, new EvaluatableString("tvåhandssvärd"), Attributes.empty(),
                        WeightMods.from(Map.of("${$sty * 2 < 31}", "X")))));

        for (double sty : new double[]{5, 15}) {
            VariableContext variables = VariableContext.newInstance();
            variables.put("sty", sty);
            for (int i = 0; i < 20; i++) {
                assertThat(TableEvaluation.fromTables(RollContext.of(random, Parameters.empty(), variables),
                        List.of(weapons)).roll("weapons").string()).as("sty " + sty).isEqualTo("dolk");
            }
        }
        VariableContext strong = VariableContext.newInstance();
        strong.put("sty", 16.0);
        assertThat(java.util.stream.IntStream.range(0, 200)
                .mapToObj(_ -> TableEvaluation.fromTables(RollContext.of(random, Parameters.empty(), strong),
                        List.of(weapons)).roll("weapons").string())
                .distinct()).containsExactlyInAnyOrder("dolk", "tvåhandssvärd");
    }

    @Test
    void aWeightConditionWithoutItsVariableDoesNotApply() {
        WeightTable only = WeightTable.from("only", Set.of(WeightRows.from(1, new EvaluatableString("x"),
                Attributes.empty(), WeightMods.from(Map.of("${$sty < 7}", "X")))));

        assertThat(TableEvaluation.fromTables(RollContext.of(random, Parameters.empty()), List.of(only)).roll("only").string()).isEqualTo("x");
    }

    @Test
    void weightConditionsAreReadOncePerRoll() {
        int[] evaluated = {0};
        se.eris.rrpg.remoterpg.generator.engine.Evaluator counting = new se.eris.rrpg.remoterpg.generator.engine.Evaluator() {
            @Override
            public int random(int range) {
                return range;
            }

            @Override
            public String evalExpression(String expression, VariableContext context) {
                evaluated[0]++;
                return random.evalExpression(expression, context);
            }
        };
        WeightTable table = WeightTable.from("t", List.of(
                WeightRows.from(1, new EvaluatableString("a"), Attributes.empty(),
                        WeightMods.from(Map.of("${d(2) == 1}", "X"))),
                WeightRows.from(1, new EvaluatableString("b"), Attributes.empty(),
                        WeightMods.from(Map.of("${d(2) == 1}", "X"))),
                WeightRows.from(1, new EvaluatableString("c"))));

        TableEvaluation.fromTables(RollContext.of(counting, Parameters.empty()), List.of(table)).roll("t");

        assertThat(evaluated[0]).isEqualTo(2);
    }

    @Test
    void aRollWithoutVariablesHasNone() {
        WeightTable reader = WeightTable.from("reader", Set.of(WeightRows.from(1,
                new EvaluatableString("${$n}"))));

        assertThatThrownBy(() -> TableEvaluation.fromTables(RollContext.of(random, Parameters.empty()), List.of(reader)).roll("reader"))
                .isInstanceOf(se.eris.rrpg.remoterpg.generator.engine.VariableNotInContextException.class)
                .hasMessage("The table reader needs the variable n");
    }

    @Test
    void onlyDollarBracketRollsATablePlainBracketsAreText() {
        WeightTable twoMetals = WeightTable.from("two_metals", Set.of(WeightRows.from(1, new EvaluatableString("$[metal] and [metal]"))));
        WeightTable metal = WeightTable.from("metal", Set.of(WeightRows.from(1, new EvaluatableString("gold"))));

        assertThat(TableEvaluation.fromTables(RollContext.of(random, Parameters.empty()), List.of(twoMetals, metal)).roll("two_metals").string())
                .isEqualTo("gold and [metal]");
    }

    @Test
    void rolledRowsAddTheirParameters() {
        WeightTable twoMetals = WeightTable.from("two_metals", Set.of(WeightRows.from(1, new EvaluatableString("$[metal] and $[metal]"))));
        WeightTable metal = WeightTable.from("metal", List.of(
                WeightRows.from(2_000_000_000, new EvaluatableString("gold"), Attributes.empty(),
                        WeightMods.from(Map.of("metal:gold", "=0")), Parameters.parse(Set.of("metal:gold"))),
                WeightRows.from(1, new EvaluatableString("silver"), Attributes.empty(),
                        WeightMods.from(Map.of("metal:silver", "=0")), Parameters.parse(Set.of(" metal:silver ")))));

        String result = TableEvaluation.fromTables(RollContext.of(random, Parameters.empty()), List.of(twoMetals, metal))
                .roll("two_metals").string();

        assertThat(result).contains("silver").contains("gold");
    }

    @Test
    void expressionsFillInTheResultAndAttributes() {
        WeightTable exp = WeightTable.from("exp", Set.of(WeightRows.from(1, new EvaluatableString("Durability: $1"),
                Attributes.from(Map.of("a1", List.of("one $1 two $1", "three"))), WeightMods.empty(),
                Set.of(), Expressions.from("d(100)+99"), Limits.empty())));

        RollResult result = TableEvaluation.fromTables(RollContext.of(random, Parameters.empty()), List.of(exp)).roll("exp");

        assertThat(result.string()).matches("Durability: 1\\d\\d");
        assertThat(result.getAttribute("a1")).hasSize(2).contains("three")
                .anyMatch(v -> v.matches("one 1\\d\\d two 1\\d\\d"));
    }

    @Test
    void resultsMayHoldDollarSigns() {
        WeightTable outer = WeightTable.from("outer", Set.of(WeightRows.from(1, new EvaluatableString("cost: $[price]"))));
        WeightTable price = WeightTable.from("price", Set.of(WeightRows.from(1, new EvaluatableString("$5"))));

        assertThat(TableEvaluation.fromTables(RollContext.of(random, Parameters.empty()), List.of(outer, price)).roll("outer").string())
                .isEqualTo("cost: $5");
    }

    @Test
    void aTableRollingItselfForeverStops() {
        WeightTable loop = WeightTable.from("loop", Set.of(WeightRows.from(1, new EvaluatableString("again $[loop]"))));

        assertThatThrownBy(() -> TableEvaluation.fromTables(RollContext.of(random, Parameters.empty()), List.of(loop)).roll("loop"))
                .isInstanceOf(TableDepthException.class);
    }

    @Test
    void aTableThatFansOutStopsLongBeforeItWouldFinish() {
        // Each level rolls the next twice: thirty levels would be about two billion rolls.
        List<Table> levels = new ArrayList<>();
        for (int i = 0; i < 30; i++) {
            levels.add(WeightTable.from("t" + i,
                    Set.of(WeightRows.from(1, new EvaluatableString("$[t" + (i + 1) + "]$[t" + (i + 1) + "]")))));
        }
        levels.add(WeightTable.from("t30", Set.of(WeightRows.from(1, new EvaluatableString("x")))));
        TableEvaluation evaluation = TableEvaluation.fromTables(RollContext.of(random, Parameters.empty()), levels);

        assertTimeoutPreemptively(Duration.ofSeconds(10), () ->
                assertThatThrownBy(() -> evaluation.roll("t0"))
                        .isInstanceOf(RollBudget.RollTooLargeException.class)
                        .isInstanceOf(IllegalStateException.class)
                        .hasMessageContaining("more than " + RollBudget.MAX_TABLE_ROLLS + " tables"));
    }

    @Test
    void aResultThatGrowsTooLongStops() {
        String half = "x".repeat(RollBudget.MAX_RESULT_LENGTH / 2 + 1);
        WeightTable outer = WeightTable.from("outer",
                Set.of(WeightRows.from(1, new EvaluatableString(half + "$[inner]"))));
        WeightTable inner = WeightTable.from("inner", Set.of(WeightRows.from(1, new EvaluatableString(half))));

        assertThatThrownBy(() -> TableEvaluation.fromTables(RollContext.of(random, Parameters.empty()),
                List.of(outer, inner)).roll("outer"))
                .isInstanceOf(RollBudget.RollTooLargeException.class)
                .hasMessageContaining("[outer]");
    }

    @Test
    void aResultIsNeverBuiltLongerThanTheLimit_theLengthIsCheckedWhileItIsPutTogether() {
        String almost = "x".repeat(RollBudget.MAX_RESULT_LENGTH - 10);
        WeightTable outer = WeightTable.from("outer",
                Set.of(WeightRows.from(1, new EvaluatableString("$[inner]$[inner]"))));
        WeightTable inner = WeightTable.from("inner", Set.of(WeightRows.from(1, new EvaluatableString(almost))));

        assertThatThrownBy(() -> TableEvaluation.fromTables(RollContext.of(random, Parameters.empty()),
                List.of(outer, inner)).roll("outer"))
                .isInstanceOf(RollBudget.RollTooLargeException.class)
                .hasMessageContaining("The result of [outer] is longer than");
    }

    /** Rolling a long result many times stops at what the request may make, long before the results are all made. */
    @Test
    void manyLongResultsStopAtWhatTheRequestMayMake() {
        String almost = "x".repeat(RollBudget.MAX_RESULT_LENGTH - 1);
        WeightTable outer = WeightTable.from("outer",
                Set.of(WeightRows.from(1, new EvaluatableString("$[big]".repeat(1000)))));
        // two rows, so that each roll on it draws a random number, which counts the rolls
        WeightTable big = WeightTable.from("big", Set.of(WeightRows.from(1, new EvaluatableString(almost)),
                WeightRows.from(1, new EvaluatableString(almost.replace('x', 'y')))));
        int[] rolls = {0};
        Evaluator counting = new BasicEvaluator() {
            @Override
            public int random(int max) {
                rolls[0]++;
                return super.random(max);
            }
        };

        assertTimeoutPreemptively(Duration.ofSeconds(10), () ->
                assertThatThrownBy(() -> TableEvaluation.fromTables(RollContext.of(counting, Parameters.empty()),
                        List.of(outer, big)).roll("outer"))
                        .isInstanceOf(RollBudget.RollTooLargeException.class)
                        .hasMessageContaining("made more than " + RollBudget.MAX_OUTPUT + " characters"));
        assertThat(rolls[0]).isLessThan((int) (RollBudget.MAX_OUTPUT / almost.length()) + 5);
    }

    @Test
    void attributeValuesCountAgainstWhatTheRequestMayMake() {
        String large = "a".repeat(RollBudget.MAX_RESULT_LENGTH);
        WeightTable outer = WeightTable.from("outer",
                Set.of(WeightRows.from(1, new EvaluatableString("$[tagged]".repeat(1000)))));
        WeightTable tagged = WeightTable.from("tagged", Set.of(WeightRows.from(1,
                new EvaluatableString(""), Attributes.from("note", large))));

        assertThatThrownBy(() -> TableEvaluation.fromTables(RollContext.of(random, Parameters.empty()),
                List.of(outer, tagged)).roll("outer"))
                .isInstanceOf(RollBudget.RollTooLargeException.class)
                .hasMessageContaining("made more than");
    }

    /**
     * A row whose many {@code ${...}} each make a long text stops once its result is too long, before it works out the
     * rest: the thousand would make fifty million characters.
     */
    @Test
    void aResultOfManyLongExpressionsStopsOnceItIsTooLong_beforeTheRestAreWorkedOut() {
        WeightTable table = WeightTable.from("t", Set.of(WeightRows.from(1,
                new EvaluatableString("${$a}".repeat(1000)))));
        CountingEvaluator counting = new CountingEvaluator();

        assertThatThrownBy(() -> TableEvaluation.fromTables(RollContext.of(counting, Parameters.empty(),
                halfOfAResult()), List.of(table)).roll("t"))
                .isInstanceOf(RollBudget.RollTooLargeException.class)
                .hasMessageContaining("The result of [t] is longer than " + RollBudget.MAX_RESULT_LENGTH);
        assertThat(counting.expressions).isEqualTo(3);
    }

    /** An attribute value is at most as long as a result may be, and stops growing once it is too long. */
    @Test
    void anAttributeValueOfManyLongExpressionsStopsOnceItIsTooLong() {
        WeightTable table = WeightTable.from("t", Set.of(WeightRows.from(1,
                new EvaluatableString(""), Attributes.from("note", "${$a}".repeat(1000)))));
        CountingEvaluator counting = new CountingEvaluator();

        assertThatThrownBy(() -> TableEvaluation.fromTables(RollContext.of(counting, Parameters.empty(),
                halfOfAResult()), List.of(table)).roll("t"))
                .isInstanceOf(RollBudget.RollTooLargeException.class)
                .hasMessageContaining("The result of [t] is longer than " + RollBudget.MAX_RESULT_LENGTH);
        assertThat(counting.expressions).isEqualTo(3);
    }

    /**
     * An entry's attribute values count against what the request may make as each is made, so the request stops
     * before it makes the rest of them.
     */
    @Test
    void attributeValuesCountAgainstWhatTheRequestMayMake_asEachIsMade() {
        String[] notes = new String[100];
        Arrays.fill(notes, "${$a}");
        WeightTable table = WeightTable.from("t", Set.of(WeightRows.from(1,
                new EvaluatableString(""), Attributes.from("note", notes))));
        VariableContext variables = VariableContext.newInstance();
        variables.put("a", "a".repeat(RollBudget.MAX_RESULT_LENGTH - 1));
        CountingEvaluator counting = new CountingEvaluator();

        assertThatThrownBy(() -> TableEvaluation.fromTables(RollContext.of(counting, Parameters.empty(), variables),
                List.of(table)).roll("t"))
                .isInstanceOf(RollBudget.RollTooLargeException.class)
                .hasMessageContaining("made more than " + RollBudget.MAX_OUTPUT);
        assertThat(counting.expressions).isEqualTo((int) (RollBudget.MAX_OUTPUT / RollBudget.MAX_RESULT_LENGTH));
    }

    /** Variables in which {@code $a} is a text half as long as a result may be. */
    private static VariableContext halfOfAResult() {
        VariableContext variables = VariableContext.newInstance();
        variables.put("a", "x".repeat(RollBudget.MAX_RESULT_LENGTH / 2));
        return variables;
    }

    @Test
    void theRollsOfOneRequestShareWhatItMayMake() {
        String longText = "x".repeat(RollBudget.MAX_RESULT_LENGTH / 2);
        WeightTable table = WeightTable.from("t", Set.of(WeightRows.from(1, new EvaluatableString(longText))));
        RollBudget.Output output = new RollBudget.Output();
        int fits = (int) (RollBudget.MAX_OUTPUT / (longText.length() + 1));

        for (int i = 0; i < fits; i++) {
            assertThat(TableEvaluation.fromTables(RollContext.of(random, Parameters.empty(),
                    VariableContext.newInstance(), output), List.of(table)).roll("t").string()).hasSize(longText.length());
        }
        assertThatThrownBy(() -> TableEvaluation.fromTables(RollContext.of(random, Parameters.empty(),
                VariableContext.newInstance(), output), List.of(table)).roll("t"))
                .hasMessageContaining("made more than");
    }

    @Test
    void aRequestThatRollsTooLongStops() {
        WeightTable table = WeightTable.from("t", Set.of(WeightRows.from(1, new EvaluatableString("x"))));
        RollBudget.Output output = new RollBudget.Output(java.time.Duration.ZERO);

        assertThatThrownBy(() -> TableEvaluation.fromTables(RollContext.of(random, Parameters.empty(),
                VariableContext.newInstance(), output), List.of(table)).roll("t"))
                .isInstanceOf(RollBudget.RollTooLargeException.class)
                .hasMessageContaining("took more than");
    }

    /** Counts the expressions it works out, with dice that roll 1. */
    private static final class CountingEvaluator implements Evaluator {
        int expressions;

        @Override
        public int random(int range) {
            return 1;
        }

        @Override
        public String evalExpression(String expression, VariableContext variables) {
            expressions++;
            return DiceExpression.evaluate(expression, this::random, variables);
        }
    }

    /** A request's budget whose five seconds are up after a handful of reads of its clock, a second each. */
    private static RollBudget.Output fiveTicks() {
        AtomicLong now = new AtomicLong();
        return new RollBudget.Output(Duration.ofSeconds(5), () -> now.addAndGet(Duration.ofSeconds(1).toNanos()));
    }

    @Test
    void theConditionsOfManyRowsStopAtTheTimeLimit_whileTheyAreRead() {
        List<WeightTableEntry> rows = new ArrayList<>();
        for (int i = 0; i < 1000; i++) {
            rows.add(WeightRows.from(1, new EvaluatableString("row " + i), Attributes.empty(),
                    WeightMods.from(Map.of("${d(6) > 0}", "*2"))));
        }
        CountingEvaluator counting = new CountingEvaluator();

        assertThatThrownBy(() -> TableEvaluation.fromTables(RollContext.of(counting, Parameters.empty(),
                VariableContext.newInstance(), fiveTicks()), List.of(WeightTable.from("t", rows))).roll("t"))
                .isInstanceOf(RollBudget.RollTooLargeException.class)
                .hasMessageContaining("took more than 5 seconds");
        assertThat(counting.expressions).isLessThan(10);
    }

    @Test
    void theExpressionsOfARowStopAtTheTimeLimit_whileTheyAreWorkedOut() {
        WeightTableEntry row = WeightRows.from(1, new EvaluatableString("$1"), Attributes.empty(),
                WeightMods.empty(), Set.of(), Expressions.from(Collections.nCopies(1000, "d(6)")),
                Limits.empty());
        CountingEvaluator counting = new CountingEvaluator();

        assertThatThrownBy(() -> TableEvaluation.fromTables(RollContext.of(counting, Parameters.empty(),
                VariableContext.newInstance(), fiveTicks()), List.of(WeightTable.from("t", List.of(row)))).roll("t"))
                .hasMessageContaining("took more than 5 seconds");
        assertThat(counting.expressions).isLessThan(10);
    }

    @Test
    void eachRollHasABudgetOfItsOwn() {
        WeightTable small = WeightTable.from("small", Set.of(WeightRows.from(1, new EvaluatableString("ok"))));
        for (int i = 0; i < RollBudget.MAX_TABLE_ROLLS + 5; i++) {
            assertThat(TableEvaluation.fromTables(RollContext.of(random, Parameters.empty()), List.of(small))
                    .roll("small").string()).isEqualTo("ok");
        }
    }

    @Test
    void weightModifiersApplyInOrder() {
        Parameter p1 = Parameter.of("p1");
        Parameter p2 = Parameter.of("p2");
        Parameter p3 = Parameter.of("p3");
        Parameter p4 = Parameter.of("p4");
        Parameter p5 = Parameter.of("p5");
        Parameter p6 = Parameter.of("p6");
        WeightMods mods = new WeightMods(Map.of(
                p1, WeightMods.Modifier.from("+1"),
                p2, WeightMods.Modifier.from("*2"),
                p3, WeightMods.Modifier.from("=0"),
                p4, WeightMods.Modifier.from("X"),
                p5, WeightMods.Modifier.from("/2"),
                p6, WeightMods.Modifier.from("*10/5")));

        assertThat(mods.getAdaptedWeight(10, Parameters.of(p1), _ -> false)).isEqualTo(11);
        assertThat(mods.getAdaptedWeight(1, Parameters.of(p2), _ -> false)).isEqualTo(2);
        assertThat(mods.getAdaptedWeight(1, Parameters.of(p1, p2), _ -> false)).isEqualTo(3);
        assertThat(mods.getAdaptedWeight(1, Parameters.of(p1, p3), _ -> false)).isEqualTo(1);
        assertThat(mods.getAdaptedWeight(1, Parameters.of(p1, p2, p4), _ -> false)).isZero();
        assertThat(mods.getAdaptedWeight(2, Parameters.of(p5), _ -> false)).isEqualTo(1);
        assertThat(mods.getAdaptedWeight(1, Parameters.of(p5), _ -> false)).isEqualTo(1);
        assertThat(mods.getAdaptedWeight(1, Parameters.of(p6), _ -> false)).isEqualTo(2);
        assertThatThrownBy(() -> WeightMods.Modifier.from("%3")).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void onlyDollarBracketsRollAndMustHoldATableName() {
        for (String ok : List.of("", "abc", "$[table]", "abc$[table]def", "$[table_1]$[table_2]", "$[färg] och $[Ålder]",
                "[plain] brackets", "$$[not rolled]")) {
            assertThat(EvaluatableString.problem(ok)).as(ok).isNull();
        }
        for (String bad : List.of("$[]", "$[", "$[hello$]", "$[a b]", "${1")) {
            assertThat(EvaluatableString.problem(bad)).as(bad).isNotNull();
        }
        assertThat(new EvaluatableString("prefix$[table1]$[table2][suffix]").getEvaluations())
                .containsExactly("table1", "table2");
        assertThat(new EvaluatableString("prefix$[table1]$[table2][suffix]")
                .apply(List.of(RollResult.of("11"), RollResult.of("22")), new RollBudget(), "t").string())
                .isEqualTo("prefix1122[suffix]");
        assertThat(new EvaluatableString("$$[metal] costs $$5").fill(List.of(), random, VariableContext.newInstance(),
                        new RollBudget(), "t")
                .apply(List.of(), new RollBudget(), "t").string()).isEqualTo("$[metal] costs $5");
    }
}
