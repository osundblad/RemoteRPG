package se.eris.rrpg.remoterpg.generator.engine;

import org.junit.jupiter.api.Test;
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

    @Test
    void supportsArithmeticAndFunctions() {
        assertThat(eval("2 + 3 * 4")).isEqualTo("14");
        assertThat(eval("(2 + 3) * 4")).isEqualTo("20");
        assertThat(eval("-3 + 1")).isEqualTo("-2");
        assertThat(eval("7 / 2")).isEqualTo("3.5");
        assertThat(eval("floor(7 / 2)")).isEqualTo("3");
        assertThat(eval("Math.ceil(7 / 2)")).isEqualTo("4");
        assertThat(eval("nd(3, 6)")).isEqualTo("18");
        assertThat(eval("max(1, d6(), 3)")).isEqualTo("6");
        assertThat(eval("d100()")).isEqualTo("100");
        assertThat(eval("clamp(d(20), 3, 18)")).isEqualTo("18");
        assertThat(eval("Math.clamp(1, 3, 18)")).isEqualTo("3");
        assertThat(eval("clamp(7.5, 3, 18)")).isEqualTo("7.5");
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
        assertThatThrownBy(() -> eval("${foo}")).isInstanceOf(VariableNotInContextException.class);
    }

    @Test
    void refusesAnythingElse() {
        for (String bad : new String[]{"", "d(0)", "java.lang.System.exit(0)", "foo()", "1 +", "(1", "'open",
                "1 / 0", "nd(5000, 6)", "d6", "1; 2", "clamp(5, 1)", "clamp(5, 9, 1)", "$"}) {
            assertThatThrownBy(() -> eval(bad)).as(bad).isInstanceOf(IllegalArgumentException.class);
        }
    }
}
