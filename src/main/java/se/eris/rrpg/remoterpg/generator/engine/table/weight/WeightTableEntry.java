package se.eris.rrpg.remoterpg.generator.engine.table.weight;

import lombok.Getter;
import se.eris.rrpg.remoterpg.generator.engine.Attributes;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatableString;
import se.eris.rrpg.remoterpg.generator.engine.Expressions;
import se.eris.rrpg.remoterpg.generator.engine.Limits;
import se.eris.rrpg.remoterpg.generator.engine.Parameter;
import se.eris.rrpg.remoterpg.generator.engine.Parameters;
import se.eris.rrpg.remoterpg.generator.engine.UsedLimits;
import se.eris.rrpg.remoterpg.generator.engine.WeightMods;
import se.eris.rrpg.remoterpg.generator.engine.table.TableEntryBase;

import java.util.Set;

public class WeightTableEntry extends TableEntryBase {
    @Getter
    private final int baseWeight;
    private final WeightMods weightMods;
    /** The parameters set when this entry is rolled. */
    @Getter
    private final Set<Parameter> parameters;
    @Getter
    private final Attributes attributes;
    @Getter
    private final Expressions expressions;
    @Getter
    private final Limits limits;

    public static WeightTableEntry from(int weight, EvaluatableString result, Attributes attributes) {
        return new WeightTableEntry(null, weight, result, attributes, WeightMods.empty(), Set.of(),
                Expressions.empty(), Limits.empty());
    }

    public static WeightTableEntry from(int weight, EvaluatableString result, Attributes attributes, WeightMods weightMods) {
        return new WeightTableEntry(null, weight, result, attributes, weightMods, Set.of(),
                Expressions.empty(), Limits.empty());
    }

    public static WeightTableEntry from(int weight, EvaluatableString evaluatableString) {
        return new WeightTableEntry(null, weight, evaluatableString, Attributes.empty(), WeightMods.empty(),
                Set.of(), Expressions.empty(), Limits.empty());
    }

    public static WeightTableEntry from(int weight, EvaluatableString evaluatableString, Attributes attributes,
                                        WeightMods weightMods, Set<Parameter> parameters) {
        return new WeightTableEntry(null, weight, evaluatableString, attributes, weightMods, parameters,
                Expressions.empty(), Limits.empty());
    }

    public static WeightTableEntry from(String id, int weight, EvaluatableString evaluatableString, Attributes attributes,
                                        WeightMods weightMods, Set<Parameter> parameters, Expressions expressions,
                                        Limits limits) {
        return new WeightTableEntry(id, weight, evaluatableString, attributes, weightMods, parameters, expressions,
                limits);
    }

    private WeightTableEntry(String id, int baseWeight, EvaluatableString result, Attributes attributes,
                             WeightMods weightMods, Set<Parameter> parameters, Expressions expressions, Limits limits) {
        super(id, result);
        this.baseWeight = baseWeight;
        this.attributes = attributes;
        this.weightMods = weightMods;
        this.parameters = Set.copyOf(parameters);
        this.expressions = expressions;
        this.limits = limits;
    }

    public int getAdaptedWeight(Parameters parameters, UsedLimits usedLimits) {
        if (usedLimits.isUnavailable(this)) {
            return 0;
        }
        return Math.max(0, weightMods.getAdaptedWeight(baseWeight, parameters));
    }

}
