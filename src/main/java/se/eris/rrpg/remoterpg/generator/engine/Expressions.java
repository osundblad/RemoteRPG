package se.eris.rrpg.remoterpg.generator.engine;

import se.eris.rrpg.remoterpg.generator.VariableContext;
import se.eris.rrpg.remoterpg.generator.engine.table.TableEntryBase;

import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;

/**
 * An entry's expressions; the value of the n:th replaces {@code $n} in the result text and attributes, see
 * {@link ResultTemplate}.
 */
public class Expressions {

    private final List<Expression> expressions;

    public static Expressions empty() {
        return new Expressions(List.of());
    }

    public static Expressions from(String... expressions) {
        return new Expressions(Stream.of(expressions).map(Expression::from).toList());
    }

    public static Expressions from(List<String> expressions) {
        if (expressions == null) {
            return Expressions.empty();
        }
        return new Expressions(expressions.stream().map(Expression::from).toList());
    }

    public Expressions(List<Expression> expressions) {
        this.expressions = expressions;
    }

    public EvaluatedTableEntry evaluate(TableEntryBase entry, Evaluator evaluator, VariableContext variables) {
        return EvaluatedTableEntry.from(entry, evaluate(evaluator, variables), evaluator, variables);
    }

    /** The value of each expression, in order. */
    private List<String> evaluate(Evaluator evaluator, VariableContext variables) {
        List<String> values = new ArrayList<>(expressions.size());
        for (Expression expression : expressions) {
            values.add(evaluator.evalExpression(expression, variables));
        }
        return values;
    }
}
