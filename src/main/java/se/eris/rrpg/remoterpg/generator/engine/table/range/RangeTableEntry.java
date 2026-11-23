package se.eris.rrpg.remoterpg.generator.engine.table.range;

import se.eris.rrpg.remoterpg.generator.engine.Attributes;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatableString;
import se.eris.rrpg.remoterpg.generator.engine.Expressions;
import se.eris.rrpg.remoterpg.generator.engine.Limits;
import se.eris.rrpg.remoterpg.generator.engine.Parameter;
import se.eris.rrpg.remoterpg.generator.engine.table.TableEntryBase;

import java.util.Map;
import java.util.Set;

public final class RangeTableEntry extends TableEntryBase {
    private final IntRange range;

    private RangeTableEntry(String id, IntRange range, EvaluatableString result, Set<Parameter> parameters, Attributes attributes, Expressions expressions, Limits limits, Map<String, String> forms) {
        super(id, result, parameters, attributes, expressions, limits, forms);
        this.range = range;
    }

    public static RangeTableEntry from(String id, IntRange range, EvaluatableString result, Attributes attributes, Set<Parameter> parameters, Expressions expressions, Limits limits, Map<String, String> forms) {
        return new RangeTableEntry(id, range, result, parameters, attributes, expressions, limits, forms);
    }

    public static RangeTableEntry from(String id, IntRange range, EvaluatableString result) {
        return new RangeTableEntry(id, range, result, Set.of(), Attributes.empty(), Expressions.empty(), Limits.empty(), Map.of());
    }

    public IntRange range() {
        return range;
    }

    public boolean overlap(RangeTableEntry other) {
        return range.overlap(other.range());
    }

    public boolean contains(int value) {
        return range.contains(value);
    }

    public boolean isFallback() {
        return range.isMatchAll();
    }

    @Override
    public String toString() {
        return "RangeTableEntry{" +
                "range=" + range +
                ", parameters=" + parameters +
                ", attributes=" + attributes +
                ", expressions=" + expressions +
                ", limits=" + limits +
                '}';
    }

}
