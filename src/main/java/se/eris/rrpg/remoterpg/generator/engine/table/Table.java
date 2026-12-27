package se.eris.rrpg.remoterpg.generator.engine.table;

import lombok.Getter;
import se.eris.rrpg.remoterpg.generator.engine.Attributes;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatedTableEntry;
import se.eris.rrpg.remoterpg.generator.engine.RollContext;
import se.eris.rrpg.remoterpg.generator.engine.Parameter;
import se.eris.rrpg.remoterpg.generator.engine.Parameters;

import java.util.Collection;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import java.util.Set;

public sealed abstract class Table permits WeightTable, RangeTable {

    @Getter
    private final String name;

    /** Set whenever the table is rolled, before its row is picked. */
    @Getter
    private final Set<Parameter> parameters;

    /** Added to every result of the table, before those of the row. */
    @Getter
    private final Attributes attributes;

    /** The table's sub-tables by name; it never changes, as parsed tables are shared between rolls and threads. */
    @Getter
    private final Map<String, Table> subTables;

    protected Table(String name, Collection<Table> subTables, Set<Parameter> parameters, Attributes attributes) {
        this.name = name;
        this.parameters = parameters;
        this.attributes = attributes;
        Map<String, Table> byName = new HashMap<>();
        subTables.forEach(table -> addSubTable(byName, table));
        // Map.copyOf takes the least memory, but long for many names whose hashes are the same
        this.subTables = byName.size() <= Parameters.FEW ? Map.copyOf(byName) : Collections.unmodifiableMap(byName);
    }

    abstract EvaluatedTableEntry roll(RollContext context);

    /** A later sub-table of the same name replaces an earlier one. */
    private static void addSubTable(Map<String, Table> byName, Table table) {
        byName.put(table.getName(), table);
    }

    public boolean hasSubTable(String table) {
        return subTables.containsKey(table);
    }

}