package se.eris.rrpg.remoterpg.generator.engine.table.weight;

import lombok.Getter;
import se.eris.rrpg.remoterpg.generator.engine.Attributes;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatableString;
import se.eris.rrpg.remoterpg.generator.engine.Expressions;
import se.eris.rrpg.remoterpg.generator.engine.Limits;
import se.eris.rrpg.remoterpg.generator.engine.Parameter;
import se.eris.rrpg.remoterpg.generator.engine.RollContext;
import se.eris.rrpg.remoterpg.generator.engine.VariableNotInContextException;
import se.eris.rrpg.remoterpg.generator.engine.WeightMods;
import se.eris.rrpg.remoterpg.generator.engine.table.TableEntryBase;

import java.util.Map;
import java.util.Set;

public class WeightTableEntry extends TableEntryBase {
    @Getter
    private final int baseWeight;
    private final WeightMods weightMods;
    /** Comes up only when the table's other rows weigh nothing in the roll; never part of the draw. */
    @Getter
    private final boolean fallback;

    /** The table's fallback row: it has no weight, weight mods or limits, as it is never drawn. */
    public static WeightTableEntry fallback(String id, EvaluatableString result, Attributes attributes,
                                            Set<Parameter> parameters, Expressions expressions,
                                            Map<String, String> forms) {
        return new WeightTableEntry(id, 0, result, attributes, WeightMods.empty(), parameters, expressions,
                Limits.empty(), forms, true);
    }

    public static WeightTableEntry fallback(EvaluatableString result) {
        return fallback(null, result, Attributes.empty(), Set.of(), Expressions.empty(), Map.of());
    }

    public static WeightTableEntry from(int weight, EvaluatableString result, Attributes attributes) {
        return new WeightTableEntry(null, weight, result, attributes, WeightMods.empty(), Set.of(),
                Expressions.empty(), Limits.empty(), Map.of(), false);
    }

    public static WeightTableEntry from(int weight, EvaluatableString result, Attributes attributes, WeightMods weightMods) {
        return new WeightTableEntry(null, weight, result, attributes, weightMods, Set.of(),
                Expressions.empty(), Limits.empty(), Map.of(), false);
    }

    public static WeightTableEntry from(int weight, EvaluatableString evaluatableString) {
        return new WeightTableEntry(null, weight, evaluatableString, Attributes.empty(), WeightMods.empty(),
                Set.of(), Expressions.empty(), Limits.empty(), Map.of(), false);
    }

    public static WeightTableEntry from(int weight, EvaluatableString evaluatableString, Attributes attributes,
                                        WeightMods weightMods, Set<Parameter> parameters) {
        return new WeightTableEntry(null, weight, evaluatableString, attributes, weightMods, parameters,
                Expressions.empty(), Limits.empty(), Map.of(), false);
    }

    public static WeightTableEntry from(String id, int weight, EvaluatableString evaluatableString, Attributes attributes,
                                        WeightMods weightMods, Set<Parameter> parameters, Expressions expressions,
                                        Limits limits) {
        return from(id, weight, evaluatableString, attributes, weightMods, parameters, expressions, limits, Map.of());
    }

    public static WeightTableEntry from(String id, int weight, EvaluatableString evaluatableString, Attributes attributes,
                                        WeightMods weightMods, Set<Parameter> parameters, Expressions expressions,
                                        Limits limits, Map<String, String> forms) {
        return new WeightTableEntry(id, weight, evaluatableString, attributes, weightMods, parameters, expressions,
                limits, forms, false);
    }

    private WeightTableEntry(String id, int baseWeight, EvaluatableString result, Attributes attributes,
                             WeightMods weightMods, Set<Parameter> parameters, Expressions expressions, Limits limits,
                             Map<String, String> forms, boolean fallback) {
        super(id, result, parameters, attributes, expressions, limits, forms);
        this.baseWeight = baseWeight;
        this.weightMods = weightMods;
        this.fallback = fallback;
    }

    /**
     * The weight in this roll: its limits, and the mods of its parameters and of its conditions, which read the roll's
     * variables. A condition with a variable that is not set does not apply, like a parameter that is not set.
     */
    public int getAdaptedWeight(RollContext context) {
        if (fallback || context.usedLimits().isUnavailable(this)) {
            return 0;
        }
        return Math.max(0, weightMods.getAdaptedWeight(baseWeight, context.parameters(), condition -> {
            try {
                return truthy(context.random().evalExpression(condition, context.variables()));
            } catch (VariableNotInContextException e) {
                return false;
            }
        }));
    }

    /** As in expressions: anything but 0, "0" and empty. */
    private static boolean truthy(String value) {
        if (value.isEmpty()) {
            return false;
        }
        try {
            return Double.parseDouble(value) != 0;
        } catch (NumberFormatException e) {
            return true;
        }
    }

}
