package se.eris.rrpg.remoterpg.generator.engine.table.range;

import se.eris.rrpg.remoterpg.generator.engine.Attributes;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatableString;
import se.eris.rrpg.remoterpg.generator.engine.Expressions;
import se.eris.rrpg.remoterpg.generator.engine.Limits;
import se.eris.rrpg.remoterpg.generator.engine.Parameter;
import se.eris.rrpg.remoterpg.generator.engine.table.TableEntryBase;

import java.util.Set;

public final class RangeTableEntry extends TableEntryBase {
    private final IntRange range;

    public RangeTableEntry(String id, IntRange range, EvaluatableString result) {
        super(id, result);
        this.range = range;
    }

    public static RangeTableEntry from(String id, IntRange range, EvaluatableString evaluatableString, Attributes attributes, Set<Parameter> parameters, Expressions expressions, Limits limits) {
        return new RangeTableEntry(id, range, evaluatableString);
    }

    public IntRange range() {
        return range;
    }
}
