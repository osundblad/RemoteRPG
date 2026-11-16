package se.eris.rrpg.remoterpg.generator.engine.table.weight;

import lombok.Getter;
import se.eris.rrpg.remoterpg.generator.engine.Attributes;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatableString;
import se.eris.rrpg.remoterpg.generator.engine.Expressions;
import se.eris.rrpg.remoterpg.generator.engine.Limits;
import se.eris.rrpg.remoterpg.generator.engine.Parameter;
import se.eris.rrpg.remoterpg.generator.engine.Parameters;
import se.eris.rrpg.remoterpg.generator.engine.RollContext;
import se.eris.rrpg.remoterpg.generator.engine.VariableNotInContextException;
import se.eris.rrpg.remoterpg.generator.engine.UsedLimits;
import se.eris.rrpg.remoterpg.generator.engine.WeightMods;
import se.eris.rrpg.remoterpg.generator.engine.table.TableEntryBase;

import java.util.Set;

public class WeightTableEntry extends TableEntryBase {
    @Getter
    private final int baseWeight;
    private final WeightMods weightMods;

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
        super(id, result, parameters, attributes, expressions, limits);
        this.baseWeight = baseWeight;
        this.weightMods = weightMods;
    }

    public int getAdaptedWeight(Parameters parameters, UsedLimits usedLimits) {
        if (usedLimits.isUnavailable(this)) {
            return 0;
        }
        return Math.max(0, weightMods.getAdaptedWeight(baseWeight, parameters));
    }

    /**
     * The weight in this roll: its limits, and the mods of its parameters and of its conditions, which read the roll's
     * variables. A condition with a variable that is not set does not apply, like a parameter that is not set.
     */
    public int getAdaptedWeight(RollContext context) {
        if (context.usedLimits().isUnavailable(this)) {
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
