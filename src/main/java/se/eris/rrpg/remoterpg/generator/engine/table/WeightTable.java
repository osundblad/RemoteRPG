package se.eris.rrpg.remoterpg.generator.engine.table;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.generator.engine.Attributes;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatedTableEntry;
import se.eris.rrpg.remoterpg.generator.engine.RollContext;
import se.eris.rrpg.remoterpg.generator.engine.Parameter;
import se.eris.rrpg.remoterpg.generator.engine.Parameters;
import se.eris.rrpg.remoterpg.generator.engine.table.weight.WeightTableEntry;

import java.util.Collection;
import java.util.Arrays;
import java.util.List;
import java.util.Set;

public final class WeightTable extends Table {

    private final List<WeightTableEntry> entries;

    public static @NonNull WeightTable from(String name, Collection<WeightTableEntry> entries) {
        return new WeightTable(name, entries, Set.of(), Set.of(), Attributes.empty());
    }

    public static @NonNull WeightTable from(String name, Collection<WeightTableEntry> entries,
                                            Collection<Table> subTables) {
        return new WeightTable(name, entries, subTables, Set.of(), Attributes.empty());
    }

    public static @NonNull WeightTable from(String name, Collection<WeightTableEntry> entries,
                                            Collection<Table> subTables, Set<Parameter> parameters,
                                            Attributes attributes) {
        return new WeightTable(name, entries, subTables, parameters, attributes);
    }

    private WeightTable(String name, Collection<WeightTableEntry> entries, Collection<Table> subTables,
                        Set<Parameter> parameters, Attributes attributes) {
        super(name, subTables, Parameters.copyOf(parameters), attributes);
        if (name == null || name.isEmpty()) {
            throw new IllegalArgumentException("A table must have a non empty name");
        }
        this.entries = List.copyOf(entries);
    }

    /**
     * A row picked by weight. Without possible entries (none, or all at weight 0) it is the table's fallback row, or
     * without one the result is empty, with a failure attribute. With only one possible row it is that row, without
     * rolling: so a derived value, which may not roll dice, can look up a table of one row, or fall back (see USAGE.md).
     */
    public EvaluatedTableEntry roll(RollContext context) {
        Parameters parameters = context.parameters();
        parameters.addAll(this.getParameters());
        // each row's weight once, so a condition (which may roll dice) is read once and the total matches the rows
        int[] weights = entries.stream().mapToInt(entry -> entry.getAdaptedWeight(context)).toArray();
        long total = Arrays.stream(weights).asLongStream().sum();
        if (total > Integer.MAX_VALUE) {
            throw new IllegalArgumentException("The weights of table %s add up to more than %d"
                    .formatted(getName(), Integer.MAX_VALUE));
        }
        int tableAdaptedWeight = (int) total;
        if (tableAdaptedWeight == 0) {
            for (int i = 0; i < entries.size(); i++) {
                if (entries.get(i).isFallback()) {
                    return chosen(i, context);
                }
            }
            return EvaluatedTableEntry.noPossibleResult(getName());
        }
        if (Arrays.stream(weights).filter(weight -> weight > 0).count() == 1) {
            return chosen(onlyPossible(weights), context);
        }
        int roll = context.random().random(tableAdaptedWeight);
        for (int i = 0; ; i++) {
            roll -= weights[i];
            if (roll <= 0) {
                return chosen(i, context);
            }
        }
    }

    /** The index of the one row with a weight above 0. */
    private static int onlyPossible(int[] weights) {
        for (int i = 0; ; i++) {
            if (weights[i] > 0) {
                return i;
            }
        }
    }

    /** The row at the index, counted as used, with its parameters and expressions. */
    private EvaluatedTableEntry chosen(int index, RollContext context) {
        WeightTableEntry entry = entries.get(index);
        context.usedLimits().addUse(entry);
        context.parameters().addAll(entry.getParameters());
        return entry.getExpressions()
                .evaluate(entry, context.random(), context.variables(), context.budget(), getName())
                .withAttributesFirst(getAttributes(), context.budget(), getName());
    }

}
