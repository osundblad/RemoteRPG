package se.eris.rrpg.remoterpg.generator.engine;

import java.security.SecureRandom;
import java.util.Random;

/** Rolls with a secure random and evaluates expressions with {@link DiceExpressions}. */
public class BasicEvaluator implements Evaluator {

    private static final Random RANDOM = new SecureRandom();

    @Override
    public int get(int range) {
        return RANDOM.nextInt(range) + 1;
    }

    @Override
    public String evalExpression(Expression expression) {
        return DiceExpressions.evaluate(expression.getExpression(), this::get);
    }
}
