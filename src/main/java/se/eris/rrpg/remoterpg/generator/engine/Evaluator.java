package se.eris.rrpg.remoterpg.generator.engine;

public interface Evaluator {

    /**
     * @return random int between 1 and range.
     */
    int get(int range);

    String evalExpression(Expression e);
}
