package se.eris.rrpg.remoterpg.generator.engine;

import se.eris.rrpg.remoterpg.generator.VariableContext;
import se.eris.rrpg.remoterpg.generator.engine.table.TableEntryBase;

import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;

/**
 * An entry's expressions; the result of the n:th replaces {@code ${n}} in the result text and attributes.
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
        return EvaluatedTableEntry.from(entry, evaluate(evaluator, variables));
    }

    private List<EvaluatedExpression> evaluate(Evaluator random, VariableContext variables) {
        List<EvaluatedExpression> evaluatedExpressions = new ArrayList<>(expressions.size());
        for (int i = 0; i < expressions.size(); i++) {
            String expressionRef = "${%d}".formatted(i + 1);
            String expressionResult = random.evalExpression(expressions.get(i), variables);
            evaluatedExpressions.add(new EvaluatedExpression(expressionRef, expressionResult));
        }
        return evaluatedExpressions;
    }
}
