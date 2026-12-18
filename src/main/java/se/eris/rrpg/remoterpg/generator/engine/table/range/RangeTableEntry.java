package se.eris.rrpg.remoterpg.generator.engine.table.range;

import org.jspecify.annotations.NonNull;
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

    private RangeTableEntry(IntRange range, EvaluatableString result, Set<Parameter> parameters,
                            Attributes attributes, Expressions expressions, Limits limits, Map<String, String> forms) {
        super(result, parameters, attributes, expressions, limits, forms);
        this.range = range;
    }

    public static @NonNull RangeTableEntry from(IntRange range, EvaluatableString result, Attributes attributes,
                                                Set<Parameter> parameters, Expressions expressions, Limits limits,
                                                Map<String, String> forms) {
        return new RangeTableEntry(range, result, parameters, attributes, expressions, limits, forms);
    }

    /** A row with only a range and a result. */
    public static @NonNull RangeTableEntry from(IntRange range, EvaluatableString result) {
        return new RangeTableEntry(range, result, Set.of(), Attributes.empty(), Expressions.empty(), Limits.empty(),
                Map.of());
    }

    public IntRange range() {
        return range;
    }

    public boolean isFallback() {
        return range.isMatchAll();
    }

    @Override
    public @NonNull String toString() {
        return "RangeTableEntry{" +
                "range=" + range +
                ", parameters=" + parameters +
                ", attributes=" + attributes +
                ", expressions=" + expressions +
                ", limits=" + limits +
                '}';
    }

}
