package se.eris.rrpg.remoterpg.generator.engine;

import java.util.Collection;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Set;

public class Table {

    private final String name;

    private final List<TableEntry> entries;

    private final Map<String, Table> subTables = new HashMap<>();

    /** Set whenever the table is rolled, before its row is picked. */
    private final Set<Parameter> setParameters;

    /** Added to every result of the table, before those of the row. */
    private final Attributes attributes;

    public static Table from(String name, Collection<TableEntry> entries) {
        return new Table(name, entries, Set.of(), Set.of(), Attributes.empty());
    }

    public static Table from(String name, Collection<TableEntry> entries, Collection<Table> subTables) {
        return new Table(name, entries, subTables, Set.of(), Attributes.empty());
    }

    public static Table from(String name, Collection<TableEntry> entries, Collection<Table> subTables,
                             Set<Parameter> setParameters, Attributes attributes) {
        return new Table(name, entries, subTables, setParameters, attributes);
    }

    private Table(String name, Collection<TableEntry> entries, Collection<Table> subTables,
                  Set<Parameter> setParameters, Attributes attributes) {
        if (name == null || name.isEmpty()) {
            throw new IllegalArgumentException("A table must have a non empty name");
        }
        this.name = name;
        this.entries = List.copyOf(entries);
        subTables.forEach(t -> this.subTables.put(t.getName(), t));
        this.setParameters = Set.copyOf(setParameters);
        this.attributes = attributes;
    }

    public String getName() {
        return name;
    }

    /** Without possible entries (none, or all at weight 0) the result is empty, with a failure attribute. */
    public EvaluatedTableEntry roll(Evaluator random, Parameters parameters, UsedLimits usedLimits) {
        parameters.addAll(setParameters);
        int tableAdaptedWeight = getTotalAdaptedWeight(parameters, usedLimits);
        if (tableAdaptedWeight == 0) {
            return EvaluatedTableEntry.noPossibleResult(name);
        }
        int roll = random.get(tableAdaptedWeight);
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

    public Map<String, Table> getSubTables() {
        return subTables;
    }
}
