package se.eris.rrpg.remoterpg.generator.engine.table;

import se.eris.rrpg.remoterpg.generator.engine.Attributes;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatedTableEntry;
import se.eris.rrpg.remoterpg.generator.engine.RollContext;
import se.eris.rrpg.remoterpg.generator.engine.Parameter;
import se.eris.rrpg.remoterpg.generator.engine.Parameters;
import se.eris.rrpg.remoterpg.generator.engine.table.weight.WeightTableEntry;
import se.eris.rrpg.remoterpg.generator.engine.UsedLimits;

import java.util.Collection;
import java.util.Iterator;
import java.util.List;
import java.util.Set;

public final class WeightTable extends Table {

    private final List<WeightTableEntry> entries;

    public static WeightTable from(String name, Collection<WeightTableEntry> entries) {
        return new WeightTable(name, entries, Set.of(), Set.of(), Attributes.empty());
    }

    public static WeightTable from(String name, Collection<WeightTableEntry> entries, Collection<Table> subTables) {
        return new WeightTable(name, entries, subTables, Set.of(), Attributes.empty());
    }

    public static WeightTable from(String name, Collection<WeightTableEntry> entries, Collection<Table> subTables,
                                   Set<Parameter> parameters, Attributes attributes) {
        return new WeightTable(name, entries, subTables, parameters, attributes);
    }

    private WeightTable(String name, Collection<WeightTableEntry> entries, Collection<Table> subTables,
                        Set<Parameter> parameters, Attributes attributes) {
        super(name, subTables, Set.copyOf(parameters), attributes);
        if (name == null || name.isEmpty()) {
            throw new IllegalArgumentException("A table must have a non empty name");
        }
        this.entries = List.copyOf(entries);
        subTables.forEach(this::addSubTable);
    }

    /**
     * Without possible entries (none, or all at weight 0) the result is empty, with a failure attribute.
     */
    public EvaluatedTableEntry roll(RollContext context) {
        Parameters parameters = context.parameters();
        UsedLimits usedLimits = context.usedLimits();
        parameters.addAll(this.getParameters());
        int tableAdaptedWeight = getTotalAdaptedWeight(parameters, usedLimits);
        if (tableAdaptedWeight == 0) {
            return EvaluatedTableEntry.noPossibleResult(getName());
        }
        int roll = context.random().random(tableAdaptedWeight);
        Iterator<WeightTableEntry> iterator = entries.iterator();
        while (true) {
            WeightTableEntry entry = iterator.next();
            roll -= entry.getAdaptedWeight(parameters, usedLimits);
            if (roll <= 0) {
                usedLimits.addUse(entry);
                parameters.addAll(entry.getParameters());
                return entry.getExpressions().evaluate(entry, context.random(), context.variables()).withAttributesFirst(getAttributes());
            }
        }
    }

    private int getTotalAdaptedWeight(Parameters parameters, UsedLimits usedLimits) {
        return entries.stream()
                .mapToInt(tableEntry -> tableEntry.getAdaptedWeight(parameters, usedLimits))
                .sum();
    }

}
