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

    public static Table from(String name, Collection<TableEntry> entries) {
        return new Table(name, entries, Set.of());
    }

    public static Table from(String name, Collection<TableEntry> entries, Collection<Table> subTables) {
        return new Table(name, entries, subTables);
    }

    private Table(String name, Collection<TableEntry> entries, Collection<Table> subTables) {
        if (name == null || name.isEmpty()) {
            throw new IllegalArgumentException("A table must have a non empty name");
        }
        this.name = name;
        this.entries = List.copyOf(entries);
        subTables.forEach(t -> this.subTables.put(t.getName(), t));
    }

    public String getName() {
        return name;
    }

    /** Without possible entries (none, or all at weight 0) the result is empty, with a failure attribute. */
    public EvaluatedTableEntry roll(Evaluator random, Parameters parameters, UsedLimits usedLimits) {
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
                return entry.getExpressions().evaluate(entry, random);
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
