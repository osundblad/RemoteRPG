package se.eris.rrpg.remoterpg.generator.engine;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.generator.VariableContext;
import se.eris.rrpg.remoterpg.generator.engine.table.TableEntryBase;

import java.util.ArrayList;
import java.util.List;

/**
 * An entry's expressions; the value of the n:th replaces {@code $n} in the result text and attributes, see
 * {@link ResultTemplate}.
 */
public class Expressions {

    private final List<String> expressions;

    public static @NonNull Expressions empty() {
        return new Expressions(List.of());
    }

    public static @NonNull Expressions from(String... expressions) {
        return new Expressions(List.of(expressions));
    }

    public static Expressions from(@Nullable List<String> expressions) {
        if (expressions == null) {
            return Expressions.empty();
        }
        return new Expressions(List.copyOf(expressions));
    }

    private Expressions(List<String> expressions) {
        this.expressions = expressions;
    }

    /** The entry of the table with these expressions worked out, see {@link EvaluatedTableEntry#from}. */
    public EvaluatedTableEntry evaluate(TableEntryBase entry, Evaluator evaluator, VariableContext variables,
                                        RollBudget budget, String tableName) {
        return EvaluatedTableEntry.from(entry, evaluate(evaluator, variables), evaluator, variables, budget,
                tableName);
    }

    /** The value of each expression, in order. */
    private List<String> evaluate(Evaluator evaluator, VariableContext variables) {
        List<String> values = new ArrayList<>(expressions.size());
        for (String expression : expressions) {
            values.add(evaluator.evalExpression(expression, variables));
        }
        return values;
    }
}
