package se.eris.rrpg.remoterpg.generator.engine.table.weight;

import se.eris.rrpg.remoterpg.generator.engine.Attributes;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatableString;
import se.eris.rrpg.remoterpg.generator.engine.Expressions;
import se.eris.rrpg.remoterpg.generator.engine.Limits;
import se.eris.rrpg.remoterpg.generator.engine.Parameter;
import se.eris.rrpg.remoterpg.generator.engine.WeightMods;

import java.util.Map;
import java.util.Set;

/** Rows of a weight table for the tests, with only what a test sets; the rest is empty. */
public final class WeightRows {

    private WeightRows() {
    }

    /** A fallback row with only a result. */
    public static WeightTableEntry fallback(EvaluatableString result) {
        return WeightTableEntry.fallback(result, Attributes.empty(), Set.of(), Expressions.empty(), Map.of());
    }

    public static WeightTableEntry from(int weight, EvaluatableString result) {
        return from(weight, result, Attributes.empty());
    }

    public static WeightTableEntry from(int weight, EvaluatableString result, Attributes attributes) {
        return from(weight, result, attributes, WeightMods.empty());
    }

    public static WeightTableEntry from(int weight, EvaluatableString result, Attributes attributes,
                                        WeightMods weightMods) {
        return from(weight, result, attributes, weightMods, Set.of());
    }

    public static WeightTableEntry from(int weight, EvaluatableString result, Attributes attributes,
                                        WeightMods weightMods, Set<Parameter> parameters) {
        return from(weight, result, attributes, weightMods, parameters, Expressions.empty(), Limits.empty());
    }

    public static WeightTableEntry from(int weight, EvaluatableString result, Attributes attributes,
                                        WeightMods weightMods, Set<Parameter> parameters, Expressions expressions,
                                        Limits limits) {
        return WeightTableEntry.from(weight, result, attributes, weightMods, parameters, expressions, limits,
                Map.of());
    }
}
