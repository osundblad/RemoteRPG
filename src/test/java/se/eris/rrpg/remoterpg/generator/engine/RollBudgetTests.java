package se.eris.rrpg.remoterpg.generator.engine;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.generator.VariableContext;

import java.time.Duration;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.LongSupplier;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** The time limit of a request, read on a clock the test moves, so the tests do not depend on how fast they run. */
class RollBudgetTests {

    private final AtomicLong now = new AtomicLong();
    private final LongSupplier clock = now::get;
    private final RollBudget.Output output = new RollBudget.Output(Duration.ofSeconds(5), clock);

    /** Counts the expressions it works out. */
    private static final class Counting implements Evaluator {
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
    void theTimeIsCheckedOnTheClock_untilTheLimitHasPassed() {
        now.set(Duration.ofSeconds(5).toNanos());
        output.checkTime("t");

        now.incrementAndGet();
        assertThatThrownBy(() -> output.checkTime("t"))
                .isInstanceOf(RollBudget.RollTooLargeException.class)
                .hasMessage("The roll took more than 5 seconds, last [t]");
        assertThatThrownBy(() -> new RollBudget(output).checkTime("u")).hasMessageEndingWith("last [u]");
    }

    @Test
    void aTimedEvaluatorWorksOutExpressions_untilTheLimitHasPassed_andThenNoMore() {
        Counting counting = new Counting();
        Evaluator timed = output.timed(counting);

        assertThat(timed.evalExpression("2 * 3", VariableContext.newInstance())).isEqualTo("6");
        assertThat(timed.random(6)).isEqualTo(1);

        now.set(Duration.ofSeconds(6).toNanos());
        String longExpression = "1" + " + 1".repeat(20);
        assertThatThrownBy(() -> timed.evalExpression(longExpression, VariableContext.newInstance()))
                .isInstanceOf(RollBudget.RollTooLargeException.class)
                .hasMessage("The roll took more than 5 seconds, last ${%s...}".formatted(longExpression.substring(0, 40)));
        assertThat(counting.expressions).isEqualTo(1);
    }

    @Test
    void anEvaluatorIsTimedOnceForAnOutput() {
        Evaluator timed = output.timed(new Counting());

        assertThat(output.timed(timed)).isSameAs(timed);
        assertThat(new RollBudget.Output(Duration.ofSeconds(5), clock).timed(timed)).isNotSameAs(timed);
    }

    @Test
    void aRollContextOfARequestWorksOutItsExpressionsWithinTheTimeLimit() {
        Counting counting = new Counting();
        RollContext context = RollContext.of(counting, Parameters.empty(), VariableContext.newInstance(), output);

        now.set(Duration.ofSeconds(6).toNanos());
        assertThatThrownBy(() -> context.random().evalExpression("1", context.variables()))
                .hasMessageContaining("took more than 5 seconds");
        assertThat(counting.expressions).isZero();
    }
}
