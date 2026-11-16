package se.eris.rrpg.remoterpg.generator.engine;

import se.eris.rrpg.remoterpg.generator.VariableContext;

/** Rolls dice and works out expressions (see {@link DiceExpression}) for the tables. */
public interface Evaluator {

    /**
     * @return random int between 1 and range.
     */
    int random(int range);

    /** The value of the expression, read with the variables (an assignment {@code name=...} sets one). */
    String evalExpression(String expression, VariableContext variables);
}
