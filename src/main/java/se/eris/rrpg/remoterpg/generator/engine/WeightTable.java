package se.eris.rrpg.remoterpg.generator.engine;

import lombok.Getter;

import java.util.Collection;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Set;

public class WeightTable {

    @Getter
    private final String name;

    private final List<TableEntry> entries;

    /** Set whenever the table is rolled, before its row is picked. */
    private final Set<Parameter> setParameters;

    /** Added to every result of the table, before those of the row. */
    private final Attributes attributes;

    @Getter
    private final Map<String, WeightTable> subTables = new HashMap<>();


    public static WeightTable from(String name, Collection<TableEntry> entries) {
        return new WeightTable(name, entries, Set.of(), Set.of(), Attributes.empty());
    }

    public static WeightTable from(String name, Collection<TableEntry> entries, Collection<WeightTable> subTables) {
        return new WeightTable(name, entries, subTables, Set.of(), Attributes.empty());
    }

    public static WeightTable from(String name, Collection<TableEntry> entries, Collection<WeightTable> subTables,
                                   Set<Parameter> setParameters, Attributes attributes) {
        return new WeightTable(name, entries, subTables, setParameters, attributes);
    }

    private WeightTable(String name, Collection<TableEntry> entries, Collection<WeightTable> subTables,
                        Set<Parameter> setParameters, Attributes attributes) {
        if (name == null || name.isEmpty()) {
            throw new IllegalArgumentException("A table must have a non empty name");
        }
        this.name = name;
        this.entries = List.copyOf(entries);
        this.setParameters = Set.copyOf(setParameters);
        this.attributes = attributes;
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
        Iterator<TableEntry> iterator = entries.iterator();
        while (true) {
            TableEntry entry = iterator.next();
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
