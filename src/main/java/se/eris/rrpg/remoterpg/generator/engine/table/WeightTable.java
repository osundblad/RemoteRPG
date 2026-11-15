package se.eris.rrpg.remoterpg.generator.engine.table;

import lombok.Getter;
import se.eris.rrpg.remoterpg.generator.engine.Attributes;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatedTableEntry;
import se.eris.rrpg.remoterpg.generator.engine.Evaluator;
import se.eris.rrpg.remoterpg.generator.engine.Parameter;
import se.eris.rrpg.remoterpg.generator.engine.Parameters;
import se.eris.rrpg.remoterpg.generator.engine.table.weight.WeightTableEntry;
import se.eris.rrpg.remoterpg.generator.engine.UsedLimits;

import java.util.Collection;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Set;

public final class WeightTable extends Table {

    private final List<WeightTableEntry> entries;

    @Getter
    private final Map<String, WeightTable> subTables = new HashMap<>();


    public static WeightTable from(String name, Collection<WeightTableEntry> entries) {
        return new WeightTable(name, entries, Set.of(), Set.of(), Attributes.empty());
    }

    public static WeightTable from(String name, Collection<WeightTableEntry> entries, Collection<WeightTable> subTables) {
        return new WeightTable(name, entries, subTables, Set.of(), Attributes.empty());
    }

    public static WeightTable from(String name, Collection<WeightTableEntry> entries, Collection<WeightTable> subTables,
                                   Set<Parameter> setParameters, Attributes attributes) {
        return new WeightTable(name, entries, subTables, setParameters, attributes);
    }

    private WeightTable(String name, Collection<WeightTableEntry> entries, Collection<WeightTable> subTables,
                        Set<Parameter> setParameters, Attributes attributes) {
        super(name, Set.copyOf(setParameters), attributes);
        if (name == null || name.isEmpty()) {
            throw new IllegalArgumentException("A table must have a non empty name");
        }
        this.entries = List.copyOf(entries);
        subTables.forEach(t -> this.subTables.put(t.getName(), t));
    }

    /**
     * Without possible entries (none, or all at weight 0) the result is empty, with a failure attribute.
     */
    public EvaluatedTableEntry roll(Evaluator random, Parameters parameters, UsedLimits usedLimits) {
        parameters.addAll(setParameters);
        int tableAdaptedWeight = getTotalAdaptedWeight(parameters, usedLimits);
        if (tableAdaptedWeight == 0) {
            return EvaluatedTableEntry.noPossibleResult(name);
        }
        int roll = random.random(tableAdaptedWeight);
        Iterator<WeightTableEntry> iterator = entries.iterator();
        while (true) {
            WeightTableEntry entry = iterator.next();
            roll -= entry.getAdaptedWeight(parameters, usedLimits);
            if (roll <= 0) {
                usedLimits.addUse(entry);
                parameters.addAll(entry.getSetParameters());
                return entry.getExpressions().evaluate(entry, random).withAttributesFirst(attributes);
            }
        }
    }

    private int getTotalAdaptedWeight(Parameters parameters, UsedLimits usedLimits) {
        return entries.stream()
                .mapToInt(tableEntry -> tableEntry.getAdaptedWeight(parameters, usedLimits))
                .sum();
    }

}
