package se.eris.rrpg.remoterpg.generator.engine;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.generator.VariableContext;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class ResultTemplateTests {

    /** Every die rolls its highest side. */
    private final Evaluator max = new Evaluator() {
        @Override
        public int random(int range) {
            return range;
        }

        @Override
        public String evalExpression(String expression, VariableContext context) {
            return DiceExpression.evaluate(expression, r -> r, context);
        }
    };

    private String apply(String text, List<String> values) {
        return apply(text, values, VariableContext.newInstance());
    }

    private String apply(String text, List<String> values, VariableContext variables) {
        return ResultTemplate.apply(text, values, max, variables, new RollBudget(), "t");
    }

    @Test
    void refsAreDigitsOnly() {
        assertThat(apply("turns $1m, then $2", List.of("300", "left"))).isEqualTo("turns 300m, then left");
    }

    @Test
    void dollarBraceIsAlwaysAnExpressionNotARef() {
        assertThat(apply("${1} gp", List.of("40"))).isEqualTo("1 gp");
        assertThat(apply("${$1 + 1} gp", List.of("40"))).isEqualTo("41 gp");
    }

    @Test
    void refsWithoutAnExpressionAreLeftAsTheyAre() {
        assertThat(apply("$3 and $2", List.of("x"))).isEqualTo("$3 and $2");
    }

    @Test
    void inlineExpressionsAreEvaluated() {
        assertThat(apply("${nd(2, 6)} gp", List.of())).isEqualTo("12 gp");
    }

    @Test
    void inlineExpressionsReadTheVariables() {
        VariableContext variables = VariableContext.newInstance();
        variables.put("value", 30);
        assertThat(apply("${floor($value/10)}d6", List.of(), variables)).isEqualTo("3d6");
    }

    @Test
    void inlineExpressionsReadTheRefs() {
        assertThat(apply("${2*$1}", List.of("21"))).isEqualTo("42");
        assertThat(apply("${'a ' + $1}", List.of("it's"))).isEqualTo("a it's");
    }

    @Test
    void aRefsValueStartingWithADollarIsText_notAVariable() {
        assertThat(apply("${$1}", List.of("$5"))).isEqualTo("$5");
        assertThat(apply("${$1 + ' each'}", List.of("$100 gold"))).isEqualTo("$100 gold each");
        assertThat(apply("${$1}", List.of("$"))).isEqualTo("$");
    }

    @Test
    void aRefWithoutAnExpressionInAnInlineExpressionStaysAsWritten() {
        VariableContext variables = VariableContext.newInstance();
        variables.put("2", "two");

        assertThat(apply("${$2}", List.of("x"), variables)).isEqualTo("two");
    }

    @Test
    void aTableRollStaysAsWrittenAndBracketsAreText() {
        assertThat(apply("$[metal] and [metal]", List.of())).isEqualTo("$[metal] and [metal]");
        assertThat(ResultTemplate.fill(ResultTemplate.parse("a $[metal] b"), List.of(), max,
                VariableContext.newInstance(), new RollBudget(), "t")).containsExactly(new ResultTemplate.Text("a "),
                new ResultTemplate.Roll("metal"), new ResultTemplate.Text(" b"));
    }

    /** A text filled in is at most as long as a result may be, a table roll written as it is counted too. */
    @Test
    void aTextFilledInIsAtMostAsLongAsAResult() {
        VariableContext variables = VariableContext.newInstance();
        variables.put("a", "x".repeat(RollBudget.MAX_RESULT_LENGTH - 2));

        assertThat(apply("${$a}ab", List.of(), variables)).hasSize(RollBudget.MAX_RESULT_LENGTH);
        assertThatThrownBy(() -> apply("${$a}abc", List.of(), variables))
                .isInstanceOf(RollBudget.RollTooLargeException.class)
                .hasMessage("The result of [t] is longer than " + RollBudget.MAX_RESULT_LENGTH + " characters");
        assertThatThrownBy(() -> apply("${$a}$[metal]", List.of(), variables))
                .hasMessage("The result of [t] is longer than " + RollBudget.MAX_RESULT_LENGTH + " characters");
    }

    @Test
    void doubleDollarIsALiteralDollar() {
        assertThat(apply("$$1 and $${d(6)} and $", List.of("x"))).isEqualTo("$1 and ${d(6)} and $");
    }

    @Test
    void anUnknownVariableIsAnError() {
        assertThatThrownBy(() -> apply("${$nope}", List.of())).isInstanceOf(VariableNotInContextException.class)
                .hasMessageContaining("nope");
    }

    @Test
    void anUnclosedExpressionOrRollIsAnError() {
        assertThatThrownBy(() -> apply("${d(6)", List.of())).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> apply("$[metal", List.of())).hasMessageContaining("never closed");
        assertThatThrownBy(() -> apply("$[two words]", List.of())).hasMessageContaining("must hold a table name");
    }

    @Test
    void aRefTooLargeForANumberIsAnError_sayingSo() {
        String message = "$12345678901 is too large a number for an expression of the row";
        assertThatThrownBy(() -> apply("$12345678901 m", List.of("1")))
                .isExactlyInstanceOf(IllegalArgumentException.class).hasMessage(message);
        assertThatThrownBy(() -> apply("${$12345678901 + 1}", List.of("1")))
                .isExactlyInstanceOf(IllegalArgumentException.class).hasMessage(message);
        assertThatThrownBy(() -> ResultTemplate.refs("${$12345678901}"))
                .isExactlyInstanceOf(IllegalArgumentException.class).hasMessage(message);
        assertThat(ResultTemplate.refs("$2147483647")).containsExactly(Integer.MAX_VALUE);
    }

    @Test
    void refsAreFoundInTextAndExpressions() {
        assertThat(ResultTemplate.refs("$1 ${2} ${$3 + 1} $$4")).containsExactly(1, 3);
    }
}
