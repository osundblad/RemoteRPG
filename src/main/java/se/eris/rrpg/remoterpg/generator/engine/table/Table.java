package se.eris.rrpg.remoterpg.generator.engine.table;

import lombok.Getter;
import se.eris.rrpg.remoterpg.generator.engine.Attributes;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatedTableEntry;
import se.eris.rrpg.remoterpg.generator.engine.Evaluator;
import se.eris.rrpg.remoterpg.generator.engine.Parameter;
import se.eris.rrpg.remoterpg.generator.engine.Parameters;
import se.eris.rrpg.remoterpg.generator.engine.UsedLimits;

import java.util.HashMap;
import java.util.Map;
import java.util.Set;

public sealed abstract class Table permits WeightTable, RangeTable {

    @Getter
    protected final String name;

    /** Set whenever the table is rolled, before its row is picked. */
    protected final Set<Parameter> setParameters;

    /** Added to every result of the table, before those of the row. */
    protected final Attributes attributes;

    @Getter
    protected final Map<String, Table> subTables = new HashMap<>();

    protected Table(String name, Set<Parameter> setParameters, Attributes attributes) {
        this.name = name;
        this.setParameters = setParameters;
        this.attributes = attributes;
    }

    abstract EvaluatedTableEntry roll(Evaluator random, Parameters parameters, UsedLimits usedLimits);
}