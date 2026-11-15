package se.eris.rrpg.remoterpg.generator.engine.table;

import lombok.Getter;
import se.eris.rrpg.remoterpg.generator.engine.Attributes;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatedTableEntry;
import se.eris.rrpg.remoterpg.generator.engine.RollContext;
import se.eris.rrpg.remoterpg.generator.engine.Parameter;

import java.util.Collection;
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

    @Getter
    private final Map<String, Table> subTables = new HashMap<>();

    protected Table(String name, Collection<Table> subTables, Set<Parameter> parameters, Attributes attributes) {
        this.name = name;
        this.parameters = parameters;
        this.attributes = attributes;
        subTables.forEach(this::addSubTable);
    }

    abstract EvaluatedTableEntry roll(RollContext context);

    public void addSubTable(Table table) {
        this.subTables.put(table.getName(), table);
    }

    public boolean hasSubTable(String table) {
        return subTables.containsKey(table);
    }

}