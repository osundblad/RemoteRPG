package se.eris.rrpg.remoterpg.generator.engine;

import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * One roll: {@code [name]} in a result is looked up among the rolled table's sub-tables, then among the sub-tables of
 * the surrounding tables, then among the project's tables.
 */
public class TableEvaluationContext {

    /** Tables nested deeper than this (usually a table that keeps rolling itself) end the roll. */
    static final int MAX_DEPTH = 100;

    private final Evaluator random;
    private final Map<String, Table> tables;
    private final TableEvaluationContext parentContext;
    private final Parameters parameters;
    private final UsedLimits usedLimits;
    private final int depth;

    static TableEvaluationContext fromTables(Evaluator random, Parameters parameters, Table... tables) {
        return fromTables(random, parameters, List.of(tables));
    }

    public static TableEvaluationContext fromTables(Evaluator random, Parameters parameters,
                                                    Collection<Table> tables) {
        return new TableEvaluationContext(random, tables.stream()
                .collect(Collectors.toMap(Table::getName, t -> t, (a, b) -> a)), null, parameters,
                new UsedLimits(), 0);
    }

    private static TableEvaluationContext fromSubTables(TableEvaluationContext parentContext, Table table) {
        return new TableEvaluationContext(parentContext.random, table.getSubTables(), parentContext,
                parentContext.parameters, parentContext.usedLimits, parentContext.depth + 1);
    }

    private TableEvaluationContext(Evaluator random, Map<String, Table> tables, TableEvaluationContext parentContext,
                                   Parameters parameters, UsedLimits usedLimits, int depth) {
        this.random = random;
        this.tables = tables;
        this.parentContext = parentContext;
        this.parameters = parameters;
        this.usedLimits = usedLimits;
        this.depth = depth;
    }

    public RollResult roll(String tableName) {
        return roll(tableName, 0);
    }

    private RollResult roll(String tableName, int nesting) {
        if (tables.containsKey(tableName)) {
            return roll(tables.get(tableName), nesting);
        }
        if (parentContext == null) {
            throw new MissingTableException(tableName);
        }
        return parentContext.roll(tableName, nesting);
    }

    private RollResult roll(Table table, int nesting) {
        if (nesting > MAX_DEPTH) {
            throw new IllegalStateException(
                    "Tables nested more than %d deep at [%s]".formatted(MAX_DEPTH, table.getName()));
        }
        EvaluatedTableEntry entry = table.roll(random, parameters, usedLimits);
        try {
            List<RollResult> evaluated = entry.getEvaluations().stream()
                    .map(evaluation -> table.getSubTables().containsKey(evaluation)
                            ? TableEvaluationContext.fromSubTables(this, table).roll(evaluation, nesting + 1)
                            : roll(evaluation, nesting + 1))
                    .toList();
            return entry.applyEvaluations(evaluated);
        } catch (MissingTableException e) {
            throw new IllegalStateException("Missing referred table [%s] in table [%s]"
                    .formatted(e.getTableName(), table.getName()));
        }
    }
}
