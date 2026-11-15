package se.eris.rrpg.remoterpg.generator.engine.table;

import se.eris.rrpg.remoterpg.generator.engine.EvaluatedTableEntry;
import se.eris.rrpg.remoterpg.generator.engine.Evaluator;
import se.eris.rrpg.remoterpg.generator.engine.MissingTableException;
import se.eris.rrpg.remoterpg.generator.engine.Parameters;
import se.eris.rrpg.remoterpg.generator.engine.RollResult;
import se.eris.rrpg.remoterpg.generator.engine.TableDepthException;
import se.eris.rrpg.remoterpg.generator.engine.UsedLimits;

import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * One roll: {@code [name]} in a result is looked up among the rolled table's sub-tables, then among the sub-tables of
 * the surrounding tables, then among the project's tables.
 */
public class TableEvaluation {

    /**
     * Tables nested deeper than this (usually a table that keeps rolling itself) end the roll.
     */
    static final int MAX_DEPTH = 100;

    private final Evaluator random;
    private final Map<String, Table> tables;
    private final TableEvaluation parentContext;
    private final Parameters parameters;
    private final UsedLimits usedLimits;
    private final int depth;

    static TableEvaluation fromTables(Evaluator random, Parameters parameters, Table... tables) {
        return fromTables(random, parameters, List.of(tables));
    }

    public static TableEvaluation fromTables(Evaluator random, Parameters parameters,
                                             Collection<Table> tables) {
        return new TableEvaluation(random, tables.stream()
                .collect(Collectors.toMap(Table::getName, t -> t, (a, _) -> a)), null, parameters,
                new UsedLimits(), 0);
    }

    private static TableEvaluation fromSubTables(TableEvaluation parentContext, Table table) {
        return new TableEvaluation(parentContext.random, table.getSubTables(), parentContext,
                parentContext.parameters, parentContext.usedLimits, parentContext.depth + 1);
    }

    private TableEvaluation(Evaluator random, Map<String, Table> tables, TableEvaluation parentContext,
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

    private RollResult roll(String tableName, int depth) {
        if (tables.containsKey(tableName)) {
            return roll(tables.get(tableName), depth);
        }
        if (parentContext == null) {
            throw new MissingTableException(tableName);
        }
        return parentContext.roll(tableName, depth);
    }

    private RollResult roll(Table table, int depth) {
        if (depth > MAX_DEPTH) {
            throw new TableDepthException(table.getName(), MAX_DEPTH);
        }
        EvaluatedTableEntry entry = table.roll(random, parameters, usedLimits);
        try {
            List<RollResult> evaluated = entry.getEvaluations().stream()
                    .map(evaluation -> table.hasSubTable(evaluation)
                            ? TableEvaluation.fromSubTables(this, table).roll(evaluation, depth + 1)
                            : roll(evaluation, depth + 1))
                    .toList();
            return entry.applyEvaluations(evaluated);
        } catch (MissingTableException e) {
            throw new IllegalStateException("Missing referred table [%s] in table [%s]"
                    .formatted(e.getTableName(), table.getName()));
        }
    }
}
