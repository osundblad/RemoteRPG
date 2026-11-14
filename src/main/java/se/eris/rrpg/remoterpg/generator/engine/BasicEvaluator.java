package se.eris.rrpg.remoterpg.generator.engine;

import se.eris.rrpg.remoterpg.generator.VariableContext;

import java.security.SecureRandom;
import java.util.Random;

/** Rolls with a secure random and evaluates expressions with {@link DiceExpression}. */
public class BasicEvaluator implements Evaluator {

    private static final Random RANDOM = new SecureRandom();

    @Override
    public int random(int range) {
        return RANDOM.nextInt(range) + 1;
    }

    @Override
    public String evalExpression(Expression expression) {
        return DiceExpression.evaluate(expression.getExpression(), this::random);
    }

    @Override
    public String evalExpression(Expression expression, VariableContext context) {
        return DiceExpression.evaluate(expression.getExpression(), this::random, context);
    }
}
