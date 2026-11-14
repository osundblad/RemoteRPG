package se.eris.rrpg.remoterpg.generator.engine;

import se.eris.rrpg.remoterpg.generator.VariableContext;

public interface Evaluator {

    /**
     * @return random int between 1 and range.
     */
    int random(int range);

    String evalExpression(Expression expression);

    String evalExpression(Expression expression, VariableContext context);
}
