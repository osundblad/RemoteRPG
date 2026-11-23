package se.eris.rrpg.remoterpg.generator.engine.table;

import se.eris.rrpg.remoterpg.generator.engine.EvaluatableString;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatedTableEntry;
import se.eris.rrpg.remoterpg.generator.engine.MissingTableException;
import se.eris.rrpg.remoterpg.generator.engine.RollResult;
import se.eris.rrpg.remoterpg.generator.engine.TableDepthException;
import se.eris.rrpg.remoterpg.generator.engine.RollContext;
import se.eris.rrpg.remoterpg.generator.engine.VariableNotInContextException;

import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * One roll: {@code [name]} in a result is looked up among the rolled table's sub-tables, then among the sub-tables of
 * the surrounding tables, then among the project's tables. A {@code $[name]} inside a row's {@code ${...}} is looked up
 * and rolled the same way, its result a number when it is one: {@code ${7 + $[rasjustering]}}. Its attributes come with
 * the row's.
 */
public class TableEvaluation {

    /**
     * Tables nested deeper than this (usually a table that keeps rolling itself) end the roll.
     */
    static final int MAX_DEPTH = 100;

    private final RollContext context;
    private final Map<String, Table> tables;
    private final TableEvaluation parentContext;
    private final int depth;

    public static TableEvaluation fromTables(RollContext context, Collection<Table> tables) {
        return new TableEvaluation(context, tables.stream()
                .collect(Collectors.toMap(Table::getName, t -> t, (a, _) -> a)), null, 0);
    }

    private static TableEvaluation fromSubTables(TableEvaluation parentContext, Table table) {
        return new TableEvaluation(parentContext.context, table.getSubTables(), parentContext,
                parentContext.depth + 1);
    }

    private TableEvaluation(RollContext context, Map<String, Table> tables, TableEvaluation parentContext,
                            int depth) {
        this.context = context;
        this.tables = tables;
        this.parentContext = parentContext;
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
        context.budget().spend(table.getName());
        try {
            // The tables rolled inside the row's ${...}, for their attributes.
            List<RollResult> inExpressions = new ArrayList<>();
            EvaluatedTableEntry entry = table.roll(context.withTables((tag, _) -> {
                if (!EvaluatableString.isTableName(tag)) {
                    throw new IllegalArgumentException(
                            "$[%s] in a table's ${...} holds only a table name (letters, digits, _)".formatted(tag));
                }
                RollResult rolled = rollFrom(table, tag, depth);
                inExpressions.add(rolled);
                return rolled.string();
            }));
            context.budget().made(table.getName(), entry.attributeSize());
            context.forms().add(table.getName(), entry);
            List<RollResult> evaluated = entry.getEvaluations().stream()
                    .map(evaluation -> rollFrom(table, evaluation, depth))
                    .toList();
            RollResult result = entry.applyEvaluations(evaluated, context.budget(), table.getName());
            for (RollResult rolled : inExpressions) {
                result = result.merge(rolled.attributes());
            }
            context.budget().made(table.getName(), result.string().length());
            return result;
        } catch (MissingTableException e) {
            throw new IllegalStateException("Missing referred table [%s] in table [%s]"
                    .formatted(e.getTableName(), table.getName()));
        } catch (VariableNotInContextException e) {
            throw e.in(table.getName());
        }
    }

    /** A table {@code table}'s row rolls: one of its sub-tables, or else one around it or of the project. */
    private RollResult rollFrom(Table table, String name, int depth) {
        return table.hasSubTable(name)
                ? TableEvaluation.fromSubTables(this, table).roll(name, depth + 1)
                : roll(name, depth + 1);
    }
}
