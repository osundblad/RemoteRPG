package se.eris.rrpg.remoterpg.generator;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import se.eris.rrpg.remoterpg.generator.engine.Attributes;
import se.eris.rrpg.remoterpg.generator.engine.BasicEvaluator;
import se.eris.rrpg.remoterpg.generator.engine.DiceExpression;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatableString;
import se.eris.rrpg.remoterpg.generator.engine.Evaluator;
import se.eris.rrpg.remoterpg.generator.engine.RollBudget;
import se.eris.rrpg.remoterpg.generator.engine.RollResult;
import se.eris.rrpg.remoterpg.generator.engine.VariableNotInContextException;
import se.eris.rrpg.remoterpg.generator.engine.table.WeightTable;
import se.eris.rrpg.remoterpg.generator.engine.table.weight.WeightRows;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicLong;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import java.util.function.BiFunction;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class FormFillerTests {

    private final List<FormFiller.Roll> rolls = new ArrayList<>();

    /** Rolls number n give "table n" with the attribute effekt "e n" and "f n". */
    private final List<VariableContext> scopes = new ArrayList<>();

    /**
     * A table "needs_x" reads the variable x; a table "sets_y" sets the variable y; a table "help" has a result that
     * holds its own tag.
     */
    private final BiFunction<FormFiller.Roll, VariableContext, RollResult> roller = (roll, variables) -> {
        switch (roll.table()) {
            case "help" -> {
                return new RollResult("Use $[help]", Attributes.empty());
            }
            case "needs_x" -> {
                return new RollResult("x is " + variables.get("x")
                        .orElseThrow(() -> new VariableNotInContextException("x")), Attributes.empty());
            }
            case "sets_y" -> variables.put("y", 7);
        }
        rolls.add(roll);
        scopes.add(variables);
        int n = rolls.size();
        return new RollResult(roll.table() + " " + n,
                Attributes.from(Map.of("effekt", List.of("e" + n, "f" + n))));
    };

    private String fill(String text) {
        return FormFiller.fill(text, roller, (expression, context) -> DiceExpression.evaluate(expression, range -> range, context));
    }

    @Test
    void tagsOfATableShareOneRoll() {
        assertThat(fill("A $[vapen.result] with a $[vapen.effekt] edge, $[vapen]"))
                .isEqualTo("A vapen 1 with a e1, f1 edge, vapen 1");
        assertThat(rolls).hasSize(1);
    }

    @Test
    void aLabeledTagIsARollOfItsOwn() {
        assertThat(fill("$[vapen] $[vapen#2] $[vapen#2.effekt] $[vapen.effekt]"))
                .isEqualTo("vapen 1 vapen 2 e2, f2 e1, f1");
    }

    @Test
    void parametersComeFromTheFirstTagThatHasAny() {
        fill("$[vapen.effekt] $[vapen race:elf, magic] $[vapen#b magic]");

        assertThat(rolls).containsExactly(new FormFiller.Roll("vapen", List.of("race:elf", "magic")),
                new FormFiller.Roll("vapen", List.of("magic")));
    }

    @Test
    void anUnknownAttributeIsEmpty() {
        assertThat(fill("[$[vapen.nothing]]")).isEqualTo("[]");
    }

    /** {@code {name}} references a derived value the sheet works out when it is shown; filling leaves it as is. */
    @Test
    void derivedValueReferencesAreLeftForTheSheet() {
        assertThat(fill("damage: \"1T8+2{skadebonus}\" $[vapen] {a}{b} ${d(4) + 1}"))
                .isEqualTo("damage: \"1T8+2{skadebonus}\" vapen 1 {a}{b} 5");
    }

    @Test
    void expressionsAreEvaluatedAtEveryTag() {
        assertThat(fill("hp: ${nd(3, 6)}, ${d(4) + 1}")).isEqualTo("hp: 18, 5");
    }

    @Test
    void variablesAreSetAndUsed() {
        assertThat(fill("FYS: ${fys=nd(3,6)} == ${$fys}")).isEqualTo("FYS: 18 == 18");
    }

    @Test
    void variableNamesCanHaveLettersOfAnyLanguage() {
        assertThat(fill("Styrka: ${styrka_å=nd(3,6)} == ${$styrka_å}")).isEqualTo("Styrka: 18 == 18");
    }

    @Test
    void missingVariablesAreIgnored() {
        assertThat(fill("FYS: ${nd(3,6)} == ${$fys}")).isEqualTo("FYS: 18 == ${$fys}");
    }

    @Test
    void variableUsedBeforeDeclaration() {
        assertThat(fill("FYS: ${$fys} == ${fys=nd(3,6)}")).isEqualTo("FYS: 18 == 18");
    }

    @Test
    void doubleDollarsAreLiteral() {
        assertThat(fill("$$[vapen] $${x} $$ $5 [a] {b}")).isEqualTo("$[vapen] ${x} $$ $5 [a] {b}");
        assertThat(rolls).isEmpty();
    }

    @Test
    void doubleDollarsStayLiteral_alsoWhenAnotherPassIsNeeded() {
        // ${a=$b} waits for b, so the form is filled in twice; the escaped tag must not become a roll in the second.
        assertThat(fill("${a=$b} ${b=1} $$[foo]")).isEqualTo("1 1 $[foo]");
        assertThat(rolls).isEmpty();
    }

    /**
     * {@code ${v1=$v2+1}} ... {@code ${v50=1}}: each pass works out every expression still waiting and settles only the
     * last, so filling it in works out 50 + 49 + ... + 1 expressions.
     */
    private static final String WAITING_CHAIN = IntStream.rangeClosed(1, 50)
            .mapToObj(i -> i == 50 ? "${v50=1}" : "${v%d=$v%d+1}".formatted(i, i + 1))
            .collect(Collectors.joining(" "));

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

    @Test
    void expressionsThatWaitForEachOtherAreFilledInPassAfterPass() {
        CountingEvaluator counting = new CountingEvaluator();

        String filled = FormFiller.fill(WAITING_CHAIN, List.of(), counting, new RollBudget.Output());

        assertThat(filled).startsWith("50 49 48 ").endsWith(" 2 1");
        assertThat(counting.expressions).isEqualTo(50 * 51 / 2);
    }

    @Test
    void theTimeLimitStopsTheFillingWhileItRuns_notOnlyOnceItIsDone() {
        CountingEvaluator counting = new CountingEvaluator();
        // a clock that moves a second each time it is read: the five seconds are up after a handful of expressions
        AtomicLong now = new AtomicLong();
        RollBudget.Output output = new RollBudget.Output(Duration.ofSeconds(5),
                () -> now.addAndGet(Duration.ofSeconds(1).toNanos()));

        assertThatThrownBy(() -> FormFiller.fill(WAITING_CHAIN, List.of(), counting, output))
                .isInstanceOf(RollBudget.RollTooLargeException.class)
                .hasMessageContaining("took more than 5 seconds");
        assertThat(counting.expressions).isLessThan(10);
    }

    @Test
    void theTablesOfAFilledInFormRollWithinTheSameTimeLimit() {
        CountingEvaluator counting = new CountingEvaluator();
        AtomicLong now = new AtomicLong();
        RollBudget.Output output = new RollBudget.Output(Duration.ofSeconds(5),
                () -> now.addAndGet(Duration.ofSeconds(1).toNanos()));
        WeightTable lots = WeightTable.from("lots", List.of(WeightRows.from(1,
                new EvaluatableString("${1}".repeat(1000)))));

        assertThatThrownBy(() -> FormFiller.fill("$[lots]", List.of(lots), counting, output))
                .hasMessageContaining("took more than 5 seconds");
        assertThat(counting.expressions).isLessThan(10);
    }

    @Test
    void aResultHoldingATagIsNotRolledAgain_soTheFormCannotGrowWithoutEnd() {
        String filled = assertTimeoutPreemptively(Duration.ofSeconds(5), () -> fill("$[help] ${$typo}"));

        assertThat(filled).isEqualTo("Use $[help] ${$typo}");
    }

    @Test
    void unreadableTagsStayAsTheyAre() {
        assertThat(fill("$[no-table] $[] ${} $[open")).isEqualTo("$[no-table] $[] ${} $[open");
    }

    @Test
    void nameIsExpressionParametersAreVariablesOfTheRoll() {
        fill("${a=2} $[vapen race:elf, v = max($a, 5) * 2, magic]");

        assertThat(rolls).containsExactly(new FormFiller.Roll("vapen", List.of("race:elf", "magic")));
        assertThat(scopes.getFirst().get("v")).contains(10.0);
        assertThat(scopes.getFirst().get("a")).contains(2.0);
    }

    @Test
    void aVariableWithAFallbackDoesNotWait_andIsNoMissingVariable() {
        assertThat(fill("${$x ?? 'none'} then ${x=1}")).isEqualTo("none then 1");
        assertThat(FormFiller.validate("${$ras ?? 'Människa'}", Set.of())).isEmpty();
        assertThat(FormFiller.validate("$[vapen ras=$ras ?? '']", Set.of("vapen"))).isEmpty();
    }

    @Test
    void aRollReadsTheFormsVariablesAndWaitsForThem() {
        assertThat(fill("$[needs_x] then ${x=nd(1, 6)}")).isEqualTo("x is 6 then 6");
    }

    @Test
    void aRollThatNeverGetsItsVariableIsLeftAsItIs() {
        assertThat(fill("$[needs_x] ${d(4)}")).isEqualTo("$[needs_x] 4");
    }

    @Test
    void whatARollSetsStaysInIt() {
        assertThat(fill("$[sets_y] ${$y}")).isEqualTo("sets_y 1 ${$y}");
        assertThat(scopes.getFirst().get("y")).contains(7);
    }

    @Test
    void aComparisonIsNoAssignment_asInExpressionsAndTheVariablesATableReads() {
        fill("$[vapen x==1, y = 2]");

        assertThat(FormFiller.assignment("x==1")).isEmpty();
        assertThat(FormFiller.assignment(" x = =1")).contains(new FormFiller.Assignment("x", "=1"));
        assertThat(rolls).containsExactly(new FormFiller.Roll("vapen", List.of("x==1")));
        assertThat(scopes.getFirst().get("y")).contains(2.0);
    }

    @Test
    void commasInQuotesDoNotSplitParameters() {
        fill("$[vapen v='a, b', magic]");

        assertThat(rolls).containsExactly(new FormFiller.Roll("vapen", List.of("magic")));
        assertThat(scopes.getFirst().get("v")).contains("a, b");
    }

    @Test
    void aTagCanPassAConditionalVariable() {
        fill("${sty=17} $[vapen v=$sty > 15 ? 'stark' : 'svag']");

        assertThat(scopes.getFirst().get("v")).contains("stark");
    }

    @Test
    void aTagVariableIsNotSeenByTheForm() {
        assertThat(fill("$[vapen v=3] ${$v}")).isEqualTo("vapen 1 ${$v}");
    }

    @Test
    void validationSeesTheVariablesOfBothBranches() {
        assertThat(FormFiller.validate("${1 ? 2 : $missing}", Set.of())).containsExactly("There is no variable named missing");
    }

    @Nested
    class AssignVariables {

        private final VariableContext scope = VariableContext.newInstance();

        private void assign(String text) {
            FormFiller.assignVariables(text, scope, (expression, context) ->
                    DiceExpression.evaluate(expression, range -> range, context));
        }

        @Test
        void setsTheVariablesInOrder() {
            assign("a=max(10, 20), value = $a + 11, name='x, y'");

            assertThat(scope.get("a")).contains(20.0);
            assertThat(scope.get("value")).contains(31.0);
            assertThat(scope.get("name")).contains("x, y");
        }

        @Test
        void aNameCanHaveLettersOfAnyLanguage() {
            assign("åsa=3, ö_2 = $åsa + 1");

            assertThat(scope.get("åsa")).contains(3.0);
            assertThat(scope.get("ö_2")).contains(4.0);
        }

        @ParameterizedTest
        @ValueSource(strings = {"", " ", ",", " , ,"})
        void emptyPartsAreSkipped(String text) {
            assign(text);

            assertThat(scope.toString()).isEqualTo("[]");
        }

        @Test
        void nothingIsNothing() {
            assign(null);

            assertThat(scope.toString()).isEqualTo("[]");
        }

        @ParameterizedTest
        @ValueSource(strings = {"31", "race:elf", "=3", "1a=2", "x==1", "x == 1"})
        void aPartThatIsNotAnAssignmentIsAnError(String text) {
            assertThatThrownBy(() -> assign(text))
                    .isInstanceOf(IllegalArgumentException.class)
                    .hasMessageContaining("is not name=expression");
        }

        @Test
        void aMissingVariableIsPassedOn() {
            assertThatThrownBy(() -> assign("a=$b"))
                    .isInstanceOf(se.eris.rrpg.remoterpg.generator.engine.VariableNotInContextException.class);
        }
    }

    @Test
    void conditionsWorkInForms() {
        assertThat(fill("${s=12} ${$s > 10 ? 'stark' : 'svag'}")).isEqualTo("12 stark");
    }

    @Test
    void validationReadsTheVariablesOfTags() {
        assertThat(FormFiller.validate("$[vapen v=$missing + 1]", Set.of("vapen")))
                .containsExactly("There is no variable named missing");
        assertThat(FormFiller.validate("${m=1} $[vapen v=$m + 1]", Set.of("vapen"))).isEmpty();
    }

    @Test
    void eachProblemSaysItsOwnLine_evenInALongFormFullOfThem() {
        String form = "$[]\n".repeat(50_000); // 200,000 characters, a broken roll on each line

        List<String> problems = FormParser.parse(form).problems();

        assertThat(problems).hasSize(50_000);
        assertThat(problems.getFirst()).startsWith("Line 1: $[] is not a roll");
        assertThat(problems.get(1)).startsWith("Line 2: ");
        assertThat(problems.getLast()).startsWith("Line 50000: ");
        assertThat(FormFiller.validate(form, Set.of())).as("the first of them, and how many more").hasSize(51)
                .startsWith(problems.getFirst(), problems.get(1)).endsWith("and 49950 more");
    }

    /**
     * A tag or expression that cannot be filled in fails with its line, its own error kept as the cause, whose message
     * the failure has, so that a caller may say where it is or leave it out.
     */
    @Test
    void aTagOrExpressionThatFails_failsWithItsLine_andItsOwnMessage() {
        BiFunction<FormFiller.Roll, VariableContext, RollResult> wolvesMissing = (roll, variables) -> {
            if (roll.table().equals("wolves")) {
                throw new IllegalStateException("No wolves");
            }
            return RollResult.of(roll.table());
        };
        BiFunction<String, VariableContext, String> dice =
                (expression, context) -> DiceExpression.evaluate(expression, range -> range, context);

        assertThatThrownBy(() -> FormFiller.fill("name: Pack $[pack]\n\nsize: $[wolves]", wolvesMissing, dice))
                .isInstanceOfSatisfying(FormFiller.LineException.class, e -> {
                    assertThat(e.line()).isEqualTo(3);
                    assertThat(e).hasMessage("No wolves").cause().isInstanceOf(IllegalStateException.class);
                });
        assertThatThrownBy(() -> FormFiller.fill("name: Pack\nhp: ${nd(3,}\n", wolvesMissing, dice))
                .isInstanceOfSatisfying(FormFiller.LineException.class, e -> {
                    assertThat(e.line()).isEqualTo(2);
                    assertThat(e.getCause()).isInstanceOf(IllegalArgumentException.class)
                            .hasMessage(e.getMessage());
                });
        // A tag that waits for a variable set on a later line, and fails once it has it, still says its own line.
        assertThatThrownBy(() -> FormFiller.fill("a: $[wolves n=$late]\nb: ${late=2}", wolvesMissing, dice))
                .isInstanceOfSatisfying(FormFiller.LineException.class, e -> assertThat(e.line()).isEqualTo(1));
    }

    @Test
    void aFormIsFilledInWithoutItsLabels_andAFailureSaysItsLineAsWritten() {
        BasicEvaluator evaluator = new BasicEvaluator();

        assertThat(FormFiller.fill("type: NPC\nlabels: [Svartfolk]\nname: X\n", true, List.of(), evaluator,
                new RollBudget.Output())).isEqualTo("type: NPC\nname: X\n");
        assertThat(FormFiller.fill("---\nlabels: [Fälla]\n---\nEn fälla.\n", false, List.of(), evaluator,
                new RollBudget.Output())).isEqualTo("En fälla.\n");
        // A text form's labels line outside a front matter is its text.
        assertThat(FormFiller.fill("labels: [A]\n", false, List.of(), evaluator, new RollBudget.Output()))
                .isEqualTo("labels: [A]\n");
        assertThatThrownBy(() -> FormFiller.fill("type: NPC\nname: X\nlabels:\n  - A\nhp: ${nd(3,}\n", true,
                List.of(), evaluator, new RollBudget.Output()))
                .isInstanceOfSatisfying(FormFiller.LineException.class, e -> assertThat(e.line()).isEqualTo(5));
        // Before its labels, a line is where it was.
        assertThatThrownBy(() -> FormFiller.fill("hp: ${nd(3,}\nlabels: [A]\n", true, List.of(), evaluator,
                new RollBudget.Output()))
                .isInstanceOfSatisfying(FormFiller.LineException.class, e -> assertThat(e.line()).isEqualTo(1));
    }

    @Test
    void theLinesOfManyPlaces_areFoundReadingEachCharacterOnce() {
        String text = "$[]\n".repeat(50_000);
        int[] reads = {0};
        CharSequence counted = new CharSequence() {
            @Override
            public int length() {
                return text.length();
            }

            @Override
            public char charAt(int index) {
                reads[0]++;
                return text.charAt(index);
            }

            @Override
            public CharSequence subSequence(int start, int end) {
                return text.subSequence(start, end);
            }
        };
        FormParser.Lines lines = new FormParser.Lines(counted);

        // A place on every line, from the start towards the end, as the problems are found
        for (int line = 1; line <= 50_000; line++) {
            assertThat(lines.of((line - 1) * 4)).isEqualTo(line);
        }

        // Counting from the start for each place would read some five billion characters; once through reads each once
        assertThat(reads[0]).isLessThanOrEqualTo(text.length());
    }

    @Test
    void validationFindsWhatIsWrong() {
        String form = """
                name: $[namn]
                weapon: $[vapen race:elf] $[vapen race:orc]
                hp: ${nd(3,}
                odd: $[a-b]
                open: ${d(6)
                """;

        assertThat(FormFiller.validate(form, Set.of("vapen")))
                .anySatisfy(w -> assertThat(w).contains("Line 5").contains("never closed"))
                .anySatisfy(w -> assertThat(w).contains("Line 4").contains("$[a-b] is not a roll"))
                .anySatisfy(w -> assertThat(w).contains("race:elf"))
                .anySatisfy(w -> assertThat(w).startsWith("${nd(3,}"))
                .anySatisfy(w -> assertThat(w).isEqualTo("There is no table called namn"))
                .hasSize(5);
        assertThat(FormFiller.validate("type: PC\nname: $[namn] ${d(6)}", Set.of("namn"))).isEmpty();
    }

    @Test
    void aFormThatWritesALongResultOverAndOverStopsAtItsLongest() {
        String longResult = "x".repeat(RollBudget.MAX_RESULT_LENGTH - 1);
        int times = FormFiller.MAX_OUTPUT_LENGTH / longResult.length() + 1;
        String form = "$[long]".repeat(times);

        assertThatThrownBy(() -> FormFiller.fill(form, (roll, variables) -> RollResult.of(longResult),
                (expression, context) -> DiceExpression.evaluate(expression, range -> range, context)))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("longer than " + FormFiller.MAX_OUTPUT_LENGTH);
        assertThat(FormFiller.fill("$[long]".repeat(times - 1), (roll, variables) -> RollResult.of(longResult),
                (expression, context) -> DiceExpression.evaluate(expression, range -> range, context)))
                .hasSize((times - 1) * longResult.length());
    }

    @Test
    void anAttributeIsJoinedOnlyUpToTheLongestResult() {
        String half = "e".repeat(RollBudget.MAX_RESULT_LENGTH / 2);
        BiFunction<FormFiller.Roll, VariableContext, RollResult> longValues = (roll, variables) ->
                new RollResult("r", Attributes.from(Map.of("effekt", List.of(half, half))));

        assertThatThrownBy(() -> FormFiller.fill("$[t.effekt]", longValues,
                (expression, context) -> DiceExpression.evaluate(expression, range -> range, context)))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("effekt values of [t] are longer than");
    }

    /**
     * Each tag of an attribute joins its values anew: a form writing a long attribute many times stops once it is
     * longer than a form may be, before it joins the rest (counted by the expression after each tag).
     */
    @Test
    void aFormThatWritesALongAttributeOverAndOverStopsOnceItIsTooLong() {
        String almost = "e".repeat(RollBudget.MAX_RESULT_LENGTH - 2);
        BiFunction<FormFiller.Roll, VariableContext, RollResult> longValue = (roll, variables) ->
                new RollResult("r", Attributes.from("effekt", almost));
        int[] expressions = {0};

        assertThatThrownBy(() -> FormFiller.fill("$[t.effekt]${1}".repeat(100), longValue, (expression, context) -> {
            expressions[0]++;
            return DiceExpression.evaluate(expression, range -> range, context);
        }))
                .isInstanceOf(IllegalStateException.class)
                .hasMessage("The filled-in form is longer than " + FormFiller.MAX_OUTPUT_LENGTH + " characters");
        assertThat(expressions[0]).isEqualTo(FormFiller.MAX_OUTPUT_LENGTH / almost.length());
    }

    /**
     * Each expression joining a long variable makes a new long text: a form of many stops once it is longer than a
     * form may be, before it works out the rest.
     */
    @Test
    void aFormOfManyLongExpressionsStopsOnceItIsTooLong() {
        // $a doubles to 81920 characters, writing each of its values on the way (163830 characters in all)
        String form = "${a='xxxxxxxxxx'}" + "${a=$a+$a}".repeat(13) + "${$a+'x'}".repeat(100);
        int[] expressions = {0};

        assertThatThrownBy(() -> FormFiller.fill(form, roller, (expression, context) -> {
            expressions[0]++;
            return DiceExpression.evaluate(expression, range -> range, context);
        }))
                .isInstanceOf(IllegalStateException.class)
                .hasMessage("The filled-in form is longer than " + FormFiller.MAX_OUTPUT_LENGTH + " characters");
        // (1000000 - 163830) / 81921 = 10.2, so the 11th fails
        assertThat(expressions[0]).isEqualTo(14 + 11);
    }

    /** What still waits for a variable is written as it is, and counts towards the form's length as well. */
    @Test
    void whatStillWaitsCountsTowardsTheLongestForm() {
        String full = "x".repeat(FormFiller.MAX_OUTPUT_LENGTH - "${$nope}".length());

        assertThat(fill(full + "${$nope}")).hasSize(FormFiller.MAX_OUTPUT_LENGTH);
        assertThatThrownBy(() -> fill(full + "x${$nope}"))
                .hasMessage("The filled-in form is longer than " + FormFiller.MAX_OUTPUT_LENGTH + " characters");
    }

    /** The warnings of very many tags do not each repeat a very long one. */
    @Test
    void whatIsWrongWithAFormHasABound() {
        String form = "$[loot " + "x".repeat(50_000) + "]" + " $[loot b]".repeat(10_000);

        List<String> warnings = FormFiller.validate(form, Set.of("loot"));

        assertThat(warnings).hasSizeLessThanOrEqualTo(51).last().asString().matches("and \\d+ more");
        assertThat(String.join("", warnings).length()).isLessThan(51 * 501);
    }
}
