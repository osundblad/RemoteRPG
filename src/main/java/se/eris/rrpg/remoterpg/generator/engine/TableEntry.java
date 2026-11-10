package se.eris.rrpg.remoterpg.generator.engine;

import lombok.Getter;

import java.util.Set;
import java.util.UUID;

public class TableEntry {
    @Getter
    private final String id;
    private final int baseWeight;
    private final WeightMods weightMods;
    /** The parameters set when this entry is rolled. */
    @Getter
    private final Set<Parameter> setParameters;
    @Getter
    private final EvaluatableString evaluatableString;
    @Getter
    private final Attributes attributes;
    @Getter
    private final Expressions expressions;
    @Getter
    private final Limits limits;

    public static TableEntry from(int weight, EvaluatableString result, Attributes attributes) {
        return new TableEntry(null, weight, result, attributes, WeightMods.empty(), Set.of(),
                Expressions.empty(), Limits.empty());
    }

    public static TableEntry from(int weight, EvaluatableString result, Attributes attributes, WeightMods weightMods) {
        return new TableEntry(null, weight, result, attributes, weightMods, Set.of(),
                Expressions.empty(), Limits.empty());
    }

    public static TableEntry from(int weight, EvaluatableString evaluatableString) {
        return new TableEntry(null, weight, evaluatableString, Attributes.empty(), WeightMods.empty(),
                Set.of(), Expressions.empty(), Limits.empty());
    }

    public static TableEntry from(int weight, EvaluatableString evaluatableString, Attributes attributes,
                                  WeightMods weightMods, Set<Parameter> setParameters) {
        return new TableEntry(null, weight, evaluatableString, attributes, weightMods, setParameters,
                Expressions.empty(), Limits.empty());
    }

    public static TableEntry from(String id, int weight, EvaluatableString evaluatableString, Attributes attributes,
                                  WeightMods weightMods, Set<Parameter> setParameters, Expressions expressions,
                                  Limits limits) {
        return new TableEntry(id, weight, evaluatableString, attributes, weightMods, setParameters, expressions,
                limits);
    }

    private TableEntry(String id, int baseWeight, EvaluatableString evaluatableString, Attributes attributes,
                       WeightMods weightMods, Set<Parameter> setParameters, Expressions expressions, Limits limits) {
        this.id = id == null ? UUID.randomUUID().toString() : id;
        this.baseWeight = baseWeight;
        this.evaluatableString = evaluatableString;
        this.attributes = attributes;
        this.weightMods = weightMods;
        this.setParameters = Set.copyOf(setParameters);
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
