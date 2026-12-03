package se.eris.rrpg.remoterpg.generator.engine;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import se.eris.rrpg.remoterpg.generator.VariableContext;

import java.util.function.IntUnaryOperator;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class DiceExpressionTests {

    /**
     * Every die rolls its highest number.
     */
    private static final IntUnaryOperator MAX = sides -> sides;

    private static String eval(String expression) {
        return eval(expression, VariableContext.newInstance());
    }

    private static String eval(String expression, VariableContext variableContext) {
        return DiceExpression.evaluate(expression, MAX, variableContext);
    }

    @Test
    void evaluatesTheExpressionsOfTheMagicItemTables() {
        assertThat(eval("d5()+1")).isEqualTo("6");
        assertThat(eval("d(9)")).isEqualTo("9");
        assertThat(eval("d10()*15")).isEqualTo("150");
        assertThat(eval("d4()*30")).isEqualTo("120");
        assertThat(eval("d(10)+9")).isEqualTo("19");
        assertThat(eval("'hello world'")).isEqualTo("hello world");
        VariableContext variableContext = VariableContext.newInstance();
        variableContext.put("foo", "bar");
        assertThat(eval("$foo", variableContext)).isEqualTo("bar");
    }

    @org.junit.jupiter.api.Nested
    class Tables {

        private final java.util.List<String> rolled = new java.util.ArrayList<>();

        private String eval(String expression) {
            return DiceExpression.evaluate(expression, MAX, VariableContext.newInstance(), (tag, variables) -> {
                rolled.add(tag);
                return tag.startsWith("number") ? " 3 " : "+T6";
            });
        }

        @Test
        void aTableRollIsItsResult() {
            assertThat(eval("$[bonus value=31]")).isEqualTo("+T6");
            assertThat(rolled).containsExactly("bonus value=31");
        }

        @Test
        void aResultThatIsANumberIsANumber() {
            assertThat(eval("$[number] + 1")).isEqualTo("4");
            assertThat(eval("'Skada ' + $[bonus]")).isEqualTo("Skada +T6");
        }

        private static String evalWith(String expression, String result) {
            return DiceExpression.evaluate(expression, MAX, VariableContext.newInstance(), (_, _) -> result);
        }

        @ParameterizedTest(name = "text($[t]) with [{0}] is [{0}]")
        @ValueSource(strings = {"+1", "-1", "1", "1.0", "+T2", ""})
        void insideTextAResultIsAsWritten(String result) {
            assertThat(evalWith("text($[t])", result)).isEqualTo(result);
        }

        @Test
        void withoutTextAModifierLosesItsSign() {
            assertThat(evalWith("$[t]", "+1")).isEqualTo("1");
            assertThat(evalWith("$[t]", "-1")).isEqualTo("-1");
        }

        @Test
        void insideTextTheRollsAreJoined() {
            assertThat(evalWith("text($[a] + $[b])", "+1")).isEqualTo("+1+1");
            assertThat(evalWith("text('sb: ' + $[t])", "+1")).isEqualTo("sb: +1");
            assertThat(evalWith("text($[t] == '+1' ? 'plus' : 'other')", "+1")).isEqualTo("plus");
        }

        @Test
        void textIsTextOutsideItToo() {
            assertThat(evalWith("text($[t]) + 1", "+1")).isEqualTo("+11");
            assertThat(evalWith("text(1 + 1)", "x")).isEqualTo("2");
            // the other functions still take numbers, so a result inside them is read as one
            assertThat(evalWith("text(max($[t], 0))", "+1")).isEqualTo("1");
        }

        @Test
        void textKeepsTheRollsOfItsOwnArgument() {
            VariableContext variables = VariableContext.newInstance();
            DiceExpression.evaluate("a=$[t]", MAX, variables, (_, _) -> "+1");
            assertThat(DiceExpression.evaluate("text($a)", MAX, variables, (_, _) -> "+1")).isEqualTo("1");
        }

        @Test
        void aBranchNotTakenInTextRollsNoTable() {
            assertThat(eval("text(1 ? 'a' : $[bonus])")).isEqualTo("a");
            assertThat(rolled).isEmpty();
        }

        @ParameterizedTest(name = "[{0}] is an error")
        @ValueSource(strings = {"text()", "text($[t], 1)", "text($[t]"})
        void textTakesOneArgument(String expression) {
            assertThatThrownBy(() -> evalWith(expression, "+1")).isInstanceOf(IllegalArgumentException.class);
        }

        @Test
        void aBranchNotTakenRollsNoTable() {
            assertThat(eval("1 ? 'a' : $[bonus]")).isEqualTo("a");
            assertThat(rolled).isEmpty();
        }

        @Test
        void withoutARollerTablesAreAnError() {
            assertThatThrownBy(() -> DiceExpressionTests.eval("$[bonus]"))
                    .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("Tables cannot be rolled here");
        }

        @Test
        void aBrokenRollIsAnError() {
            assertThatThrownBy(() -> eval("$[bonus")).hasMessageContaining("$[ is never closed");
            assertThatThrownBy(() -> eval("$[ ]")).hasMessageContaining("names no table");
        }
    }

    @Test
    void conditionsChooseAValue() {
        assertThat(eval("1 < 2 ? 'a' : 'b'")).isEqualTo("a");
        assertThat(eval("1 > 2 ? 'a' : 'b'")).isEqualTo("b");
        VariableContext v = VariableContext.newInstance();
        v.put("v", 8);
        assertThat(eval("$v <= 5 ? 'none' : $v <= 10 ? 'd4' : 'd6'", v)).isEqualTo("d4");
        assertThat(eval("1 ? 0 ? 'x' : 'y' : 'z'")).isEqualTo("y");
        assertThat(eval("(2 > 1 ? 3 : 4) * 2")).isEqualTo("6");
        assertThat(eval("max(1 > 0 ? 7 : 2, 3)")).isEqualTo("7");
    }

    @Test
    void comparisonsAndLogicGiveOneOrZero() {
        assertThat(eval("2 == 2")).isEqualTo("1");
        assertThat(eval("2 != 2")).isEqualTo("0");
        assertThat(eval("2 <= 2")).isEqualTo("1");
        assertThat(eval("3 >= 4")).isEqualTo("0");
        assertThat(eval("'orch' == 'orch'")).isEqualTo("1");
        assertThat(eval("'orch' != 'alv'")).isEqualTo("1");
        assertThat(eval("'7' == 7")).isEqualTo("1");
        assertThat(eval("1 + 1 == 2 && 3 > 2")).isEqualTo("1");
        assertThat(eval("0 || 'x'")).isEqualTo("1");
        assertThat(eval("!0")).isEqualTo("1");
        assertThat(eval("!'0'")).isEqualTo("1");
        assertThat(eval("!''")).isEqualTo("1");
        assertThat(eval("1 && 0 || 1")).isEqualTo("1");
    }

    @Test
    void aVariableWithAFallbackIsTheFallbackWhenItIsNotSet() {
        VariableContext v = VariableContext.newInstance();
        v.put("ras", "Alv");
        v.put("STY", 12.0);

        assertThat(eval("$ras ?? 'Människa'", v)).isEqualTo("Alv");
        assertThat(eval("$saknas ?? 'Människa'", v)).isEqualTo("Människa");
        assertThat(eval("$saknas ?? ''", v)).isEmpty();
        assertThat(eval("$a ?? $b ?? 3", v)).isEqualTo("3");
        assertThat(eval("$saknas ?? $STY", v)).isEqualTo("12");
        // it binds to the variable before it
        assertThat(eval("$saknas ?? 1 + 2", v)).isEqualTo("3");
        assertThat(eval("$STY ?? 1 + 2", v)).isEqualTo("14");
        assertThat(eval("($ras ?? 'Människa') == 'Alv' ? 1 : 0", v)).isEqualTo("1");
        assertThat(eval("$saknas ?? ($STY / 2)", v)).isEqualTo("6");
    }

    @Test
    void aFallbackIsOnlyWorkedOutWhenItIsUsed_butAlwaysRead() {
        int[] rolls = {0};
        IntUnaryOperator counting = sides -> {
            rolls[0]++;
            return sides;
        };
        VariableContext v = VariableContext.newInstance();
        v.put("x", 2.0);

        assertThat(DiceExpression.evaluate("$x ?? d(6)", counting, v)).isEqualTo("2");
        assertThat(rolls[0]).isZero();
        assertThat(DiceExpression.evaluate("$y ?? d(6)", counting, v)).isEqualTo("6");
        assertThat(rolls[0]).isOne();
        assertThat(eval("0 ? $saknas ?? 1 : 5")).isEqualTo("5");
        assertThatThrownBy(() -> eval("$x ?? (1 +", v)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> eval("1 ?? 2")).hasMessageContaining("?? follows a variable");
        assertThatThrownBy(() -> eval("(1) ?? 2")).hasMessageContaining("?? follows a variable");
    }

    @Test
    void checkingTellsAVariableWithAFallbackFromOneThatMustBeSet() {
        se.eris.rrpg.remoterpg.generator.ValidatingVariableContext checking =
                se.eris.rrpg.remoterpg.generator.ValidatingVariableContext.newInstance();

        DiceExpression.evaluate("($ras ?? 'x') + $STY", MAX, checking);

        assertThat(checking.missingVariables()).containsExactly("STY");
        assertThat(checking.optionalVariables()).containsExactly("ras");
    }

    @Test
    void onlyTheChosenBranchIsEvaluated() {
        int[] rolls = {0};
        IntUnaryOperator counting = sides -> {
            rolls[0]++;
            return sides;
        };
        assertThat(DiceExpression.evaluate("1 ? 5 : d(6) + nd(3, 6)", counting)).isEqualTo("5");
        assertThat(DiceExpression.evaluate("0 && d(6)", counting)).isEqualTo("0");
        assertThat(DiceExpression.evaluate("1 || d(6)", counting)).isEqualTo("1");
        assertThat(rolls[0]).isZero();

        assertThat(eval("0 ? $missing : 1")).isEqualTo("1");
        assertThat(eval("0 && $missing")).isEqualTo("0");
        assertThat(eval("1 ? 2 : 1 / 0")).isEqualTo("2");
        assertThat(eval("1 ? 2 : clamp(1, 5, $missing) + ndh(3, $missing, 6) + 'a' * 2")).isEqualTo("2");
        assertThatThrownBy(() -> eval("1 ? $missing : 0")).isInstanceOf(VariableNotInContextException.class);
    }

    @ParameterizedTest
    @ValueSource(strings = {"åsa", "Ölstyrka", "s_2", "ÄR_3"})
    void aVariableNameHasLettersOfAnyLanguageDigitsAndUnderscores(String name) {
        VariableContext v = VariableContext.newInstance();

        assertThat(eval(name + "=4", v)).isEqualTo("4");
        assertThat(v.get(name)).contains(4.0);
        assertThat(eval("$" + name + " + 1", v)).isEqualTo("5");
    }

    @Test
    void assignmentsAndComparisonsAreTold() {
        VariableContext v = VariableContext.newInstance();
        v.put("a", 5);
        assertThat(eval("x=$a > 3 ? 'big' : 'small'", v)).isEqualTo("big");
        assertThat(v.get("x")).contains("big");
        assertThat(eval("$a==5", v)).isEqualTo("1");
        assertThat(eval(" y = 2", v)).isEqualTo("2");
        assertThat(v.get("y")).contains(2.0);
        assertThatThrownBy(() -> eval("y==2", v)).isInstanceOf(IllegalArgumentException.class)
                .hasMessage("Expected '(' in expression [y==2]");
        assertThatThrownBy(() -> eval("1 ? 2")).isInstanceOf(IllegalArgumentException.class).hasMessageContaining("':'");
        assertThatThrownBy(() -> eval("1 = 2")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> eval("1 ? 2 : (")).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void anAssignmentMayHaveSpacesAroundItsEquals_asTagParametersMay() {
        VariableContext v = VariableContext.newInstance();

        assertThat(eval("x = 5", v)).isEqualTo("5");
        assertThat(eval(" y =$x + 1", v)).isEqualTo("6");
        assertThat(v.get("y")).contains(6.0);
        assertThat(eval("$x == 5", v)).isEqualTo("1");
    }

    @Test
    void anUnexpectedCharacterAfterAnAssignmentIsNamedRightly() {
        assertThatThrownBy(() -> eval("x=1 2")).hasMessageContaining("Unexpected '2'");
    }

    @Test
    void supportsArithmeticAndFunctions() {
        assertThat(eval("2 + 3 * 4")).isEqualTo("14");
        assertThat(eval("(2 + 3) * 4")).isEqualTo("20");
        assertThat(eval("-3 + 1")).isEqualTo("-2");
        assertThat(eval("7 / 2")).isEqualTo("3.5");
        assertThat(eval("floor(7 / 2)")).isEqualTo("3");
        assertThat(eval("ceil(7 / 2)")).isEqualTo("4");
        assertThat(eval("nd(3, 6)")).isEqualTo("18");
        assertThat(eval("max(1, d6(), 3)")).isEqualTo("6");
        assertThat(eval("d100()")).isEqualTo("100");
        assertThat(eval("clamp(d(20), 3, 18)")).isEqualTo("18");
        assertThat(eval("clamp(1, 3, 18)")).isEqualTo("3");
        assertThatThrownBy(() -> eval("Math.min(1, 2)")).hasMessageContaining("Unknown function 'Math.min'");
        assertThat(eval("clamp(7.5, 3, 18)")).isEqualTo("7.5");
    }

    /** Dice as the dice log and players write them, besides the functions. */
    @Nested
    class DiceAsWritten {

        @ParameterizedTest(name = "[{0}] is {1}")
        @CsvSource(delimiter = '|', value = {
                "d20|20", "D20|20", "T10|10", "t6|6", "1d10|10", "3d6|18", "2T6 + 1|13", "1T10 + 2d4|18",
                "0d6|0", "d6 * 2|12", "-d6|-6", "(d4)|4", "max(d6, 2d4)|8", "1 > 0 ? d8 : d12|8"})
        void rollsDiceWrittenAsPlayersWriteThem(String expression, String value) {
            assertThat(eval(expression)).isEqualTo(value);
        }

        @Test
        void eachDieIsRolled() {
            java.util.List<Integer> sides = new java.util.ArrayList<>();
            DiceExpression.evaluate("2d6 + T10 + d(4)", s -> {
                sides.add(s);
                return 1;
            });
            assertThat(sides).containsExactly(6, 6, 10, 4);
        }

        @Test
        void aBranchNotTakenRollsNoDice() {
            assertThat(DiceExpression.evaluate("0 ? 3d6 : 1", _ -> {
                throw new AssertionError("rolled");
            })).isEqualTo("1");
        }

        @Test
        void aFunctionCalledLikeADieIsStillTheFunction() {
            assertThat(eval("d6()")).isEqualTo("6");
            assertThatThrownBy(() -> eval("d6(2)")).hasMessageContaining("d6() takes 0 arguments");
        }

        @Test
        void aVariableNamedLikeADieIsTheVariable() {
            VariableContext variables = VariableContext.newInstance();
            variables.put("d20", 3.0);
            assertThat(eval("$d20 + 1", variables)).isEqualTo("4");
        }
    }

    /** The dice that a record of the dice is told did not count. */
    @Nested
    class DroppedDice {

        private final java.util.List<String> dropped = new java.util.ArrayList<>();
        private int next;

        private String eval(String expression, int... faces) {
            return DiceExpression.evaluate(expression, new DiceRecord() {
                @Override
                public int applyAsInt(int sides) {
                    return faces[next++];
                }

                @Override
                public void dropped(int sides, int face) {
                    dropped.add("d" + sides + ":" + face);
                }
            });
        }

        @Test
        void theLowerOfTheHighestKeptAreDropped() {
            assertThat(eval("ndh(1, 2, 20) + 3", 7, 15)).isEqualTo("18");
            assertThat(dropped).containsExactly("d20:7");
        }

        @Test
        void theHigherOfTheLowestKeptAreDropped() {
            assertThat(eval("ndl(2, 4, 6)", 6, 2, 5, 1)).isEqualTo("3");
            assertThat(dropped).containsExactly("d6:5", "d6:6");
        }

        @Test
        void diceThatAllCountAreNotDropped() {
            assertThat(eval("nd(2, 6) + 2d4 + ndh(2, 2, 8)", 1, 2, 3, 4, 5, 6)).isEqualTo("21");
            assertThat(dropped).isEmpty();
        }
    }

    @Test
    void joinsTextLikeJavaScript() {
        assertThat(eval("'x' + 2")).isEqualTo("x2");
        assertThat(eval("d6() + ' gp'")).isEqualTo("6 gp");
    }

    @Test
    void rollsWithinTheDie() {
        for (int i = 0; i < 200; i++) {
            int value = Integer.parseInt(DiceExpression.evaluate("d(6)", new BasicEvaluator()::random));
            assertThat(value).isBetween(1, 6);
        }
    }

    @Test
    void missingVariable() {
        assertThatThrownBy(() -> eval("$foo")).isInstanceOf(VariableNotInContextException.class);
        assertThatThrownBy(() -> eval("${foo}")).hasMessageStartingWith("$ needs a variable name");
        assertThatThrownBy(() -> eval("$foo + 1")).hasMessage("The variable foo is not set");
    }

    @Test
    void refusesAnythingElse() {
        for (String bad : new String[]{"", "d(0)", "java.lang.System.exit(0)", "foo()", "1 +", "(1", "'open",
                "1 / 0", "nd(5000, 6)", "d6x", "2dx", "1.5d6", "1; 2", "clamp(5, 1)", "clamp(5, 9, 1)", "$",
                "5000d6", "d0", "2T0", "d10000000"}) {
            assertThatThrownBy(() -> eval(bad)).as(bad).isInstanceOf(IllegalArgumentException.class);
        }
    }

    /** A text is at most DiceExpression.MAX_TEXT_LENGTH characters, however it is built. */
    @Nested
    class TextLength {

        private static final int LIMIT = DiceExpression.MAX_TEXT_LENGTH;
        private final VariableContext variables = VariableContext.newInstance();

        @Test
        void aVariableThatKeepsDoublingItselfFailsAtTheLimit_insteadOfFillingTheMemory() {
            eval("a='xxxxxxxxxx'", variables);

            assertThatThrownBy(() -> {
                for (int i = 0; i < 40; i++) {
                    eval("a=$a+$a", variables);
                }
            }).isInstanceOf(IllegalArgumentException.class).hasMessageContaining("longer than " + LIMIT);
            assertThat(eval("$a", variables)).hasSizeLessThanOrEqualTo(LIMIT);
        }

        @Test
        void joinsTextUpToTheLimit() {
            variables.put("a", "x".repeat(LIMIT - 1));

            assertThat(eval("$a + 'y'", variables)).hasSize(LIMIT).endsWith("y");
            assertThatThrownBy(() -> eval("$a + 'yz'", variables)).hasMessageContaining("longer than " + LIMIT);
            assertThatThrownBy(() -> eval("$a + 10", variables)).hasMessageContaining("longer than " + LIMIT);
        }

        @Test
        void keepsNoTableResultLongerThanTheLimitInAVariable() {
            String huge = "x".repeat(LIMIT + 1);

            assertThatThrownBy(() -> DiceExpression.evaluate("t=$[big]", MAX, variables, (tag, scope) -> huge))
                    .hasMessageContaining("longer than " + LIMIT);
            assertThat(variables.get("t")).isEmpty();
        }
    }

    @Nested
    class Nesting {

        @Test
        void parenthesesAndSignsNestUpToTheLimit() {
            int limit = DiceExpression.MAX_NESTING - 1;

            assertThat(eval("(".repeat(limit) + "1" + ")".repeat(limit))).isEqualTo("1");
            assertThat(eval("-".repeat(limit) + "1")).isEqualTo(limit % 2 == 0 ? "1" : "-1");
        }

        @ParameterizedTest
        @ValueSource(strings = {"(", "-", "!", "+"})
        void nestingDeeperThanTheLimitIsAnError_notAStackOverflow(String opening) {
            int depth = DiceExpression.MAX_LENGTH / 2 - 1;
            String closing = opening.equals("(") ? ")".repeat(depth) : "";

            assertThatThrownBy(() -> eval(opening.repeat(depth) + "1" + closing))
                    .isInstanceOf(IllegalArgumentException.class).hasMessageStartingWith("Nested too deep");
        }

        @Test
        void chainedConditionsNestToo() {
            int depth = DiceExpression.MAX_NESTING + 1;
            String chain = "1?".repeat(depth) + "1" + ":0".repeat(depth);

            assertThatThrownBy(() -> eval(chain)).hasMessageStartingWith("Nested too deep");
        }

        @Test
        void tablesRolledInsideAnExpressionCountTheNestingAroundThem() {
            String nested = "(".repeat(40) + "$[t]" + ")".repeat(40);
            int[] rolls = {0};
            DiceExpression.TableRoller tables = new DiceExpression.TableRoller() {
                @Override
                public String roll(String tag, VariableContext variables) {
                    rolls[0]++;
                    return DiceExpression.evaluate(nested, MAX, variables, this);
                }
            };

            assertThatThrownBy(() -> DiceExpression.evaluate(nested, MAX, VariableContext.newInstance(), tables))
                    .isInstanceOf(IllegalArgumentException.class).hasMessageStartingWith("Nested too deep");
            assertThat(rolls[0]).isLessThan(DiceExpression.MAX_TOTAL_NESTING / 40 + 1);
            // the count goes back to zero after the error
            int limit = DiceExpression.MAX_NESTING - 1;
            assertThat(eval("(".repeat(limit) + "1" + ")".repeat(limit))).isEqualTo("1");
        }

        @Test
        void eachTableRolledInsideAnExpressionCountsSeveralLevels() {
            int[] rolls = {0};
            DiceExpression.TableRoller tables = new DiceExpression.TableRoller() {
                @Override
                public String roll(String tag, VariableContext variables) {
                    rolls[0]++;
                    return DiceExpression.evaluate("1 + $[t]", MAX, variables, this);
                }
            };

            assertThatThrownBy(() -> DiceExpression.evaluate("1 + $[t]", MAX, VariableContext.newInstance(), tables))
                    .isInstanceOf(IllegalArgumentException.class).hasMessageStartingWith("Nested too deep");
            // Each level is the expression's one level and the table's, until the last table's expression is too deep;
            // counting the tables as nothing went 256 deep.
            assertThat(rolls[0]).isEqualTo(DiceExpression.MAX_TOTAL_NESTING / (1 + DiceExpression.TABLE_NESTING) + 1);
        }
    }

    @Nested
    class Mistakes {

        @ParameterizedTest
        @ValueSource(strings = {"$ + 1", "1 + $", "$(1)", "$'a'", "$?", "$??1"})
        void aDollarWithoutAVariableNameIsAnError(String expression) {
            assertThatThrownBy(() -> eval(expression)).isInstanceOf(IllegalArgumentException.class)
                    .hasMessage("$ needs a variable name in expression [" + expression + "]");
        }

        @Test
        void aDollarInTheMiddleNeedsAName() {
            assertThatThrownBy(() -> eval("$ + 1")).hasMessage("$ needs a variable name in expression [$ + 1]");
        }

        @Test
        void aDieWithTooManySidesToCountIsAnErrorOfTheExpression() {
            assertThatThrownBy(() -> eval("d99999999999()")).isInstanceOf(IllegalArgumentException.class)
                    .isNotInstanceOf(NumberFormatException.class)
                    .hasMessage("A die needs 1 to %d sides, not 99999999999 in expression [d99999999999()]"
                            .formatted(DiceExpression.MAX_SIDES));
        }
    }

    /** A weight's condition is true as an expression's value is: the same text the same everywhere. */
    @ParameterizedTest
    @CsvSource(value = {"''|false", "0|false", "1|true", "0.0|true", "00|true", "' 0'|true", "no|true"},
            delimiter = '|')
    void aValueIsTrueUnlessItIsEmptyOr0(String value, boolean truth) {
        assertThat(DiceExpression.truthy(value)).isEqualTo(truth);
    }
}
