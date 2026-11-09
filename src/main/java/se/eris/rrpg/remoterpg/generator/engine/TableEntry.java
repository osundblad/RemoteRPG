package se.eris.rrpg.remoterpg.generator.engine;

import java.util.UUID;

public class TableEntry {
    private final String id;
    private final int baseWeight;
    private final WeightMods weightMods;
    private final ModParameters modParameters;
    private final EvaluatableString evaluatableString;
    private final Attributes attributes;
    private final Expressions expressions;
    private final Limits limits;

    public static TableEntry from(int weight, EvaluatableString result, Attributes attributes) {
        return new TableEntry(null, weight, result, attributes, WeightMods.empty(), ModParameters.empty(),
                Expressions.empty(), Limits.empty());
    }

    public static TableEntry from(int weight, EvaluatableString result, Attributes attributes, WeightMods weightMods) {
        return new TableEntry(null, weight, result, attributes, weightMods, ModParameters.empty(),
                Expressions.empty(), Limits.empty());
    }

    public static TableEntry from(int weight, EvaluatableString evaluatableString) {
        return new TableEntry(null, weight, evaluatableString, Attributes.empty(), WeightMods.empty(),
                ModParameters.empty(), Expressions.empty(), Limits.empty());
    }

    public static TableEntry from(int weight, EvaluatableString evaluatableString, Attributes attributes,
                                  WeightMods weightMods, ModParameters modParameters) {
        return new TableEntry(null, weight, evaluatableString, attributes, weightMods, modParameters,
                Expressions.empty(), Limits.empty());
    }

    public static TableEntry from(String id, int weight, EvaluatableString evaluatableString, Attributes attributes,
                                  WeightMods weightMods, ModParameters modParameters, Expressions expressions,
                                  Limits limits) {
        return new TableEntry(id, weight, evaluatableString, attributes, weightMods, modParameters, expressions,
                limits);
    }

    private TableEntry(String id, int baseWeight, EvaluatableString evaluatableString, Attributes attributes,
                       WeightMods weightMods, ModParameters modParameters, Expressions expressions, Limits limits) {
        this.id = id == null ? UUID.randomUUID().toString() : id;
        this.baseWeight = baseWeight;
        this.evaluatableString = evaluatableString;
        this.attributes = attributes;
        this.weightMods = weightMods;
        this.modParameters = modParameters;
        this.expressions = expressions;
        this.limits = limits;
    }

    public String getId() {
        return id;
    }

    public Attributes getAttributes() {
        return attributes;
    }

    public EvaluatableString getEvaluatableString() {
        return evaluatableString;
    }

    public Expressions getExpressions() {
        return expressions;
    }

    public int getAdaptedWeight(Parameters parameters, UsedLimits usedLimits) {
        if (usedLimits.isUnavailable(this)) {
            return 0;
        }
        return Math.max(0, weightMods.getAdaptedWeight(baseWeight, parameters));
    }

    public ModParameters getModParameters() {
        return modParameters;
    }

    public Limits getLimits() {
        return limits;
    }
}
