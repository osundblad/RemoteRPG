package se.eris.rrpg.remoterpg.generator.engine;

public class Expression {

    final String expression;

    public static Expression from(String expression) {
        return new Expression(expression);
    }

    private Expression(String expression) {
        this.expression = expression;
    }

    public String getExpression() {
        return expression;
    }
}
