package se.eris.rrpg.remoterpg.generator.engine.table.weight;

import lombok.Getter;
import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.generator.engine.Attributes;
import se.eris.rrpg.remoterpg.generator.engine.DiceExpression;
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
    private final int baseWeight;
    private final WeightMods weightMods;
    /** Comes up only when the table's other rows weigh nothing in the roll; never part of the draw. */
    @Getter
    private final boolean fallback;

    /** The table's fallback row: it has no weight, weight mods or limits, as it is never drawn. */
    public static @NonNull WeightTableEntry fallback(EvaluatableString result, Attributes attributes,
                                                     Set<Parameter> parameters, Expressions expressions,
                                                     Map<String, String> forms) {
        return new WeightTableEntry(0, result, attributes, WeightMods.empty(), parameters, expressions,
                Limits.empty(), forms, true);
    }

    public static @NonNull WeightTableEntry from(int weight, EvaluatableString result, Attributes attributes,
                                                 WeightMods weightMods, Set<Parameter> parameters,
                                                 Expressions expressions, Limits limits, Map<String, String> forms) {
        return new WeightTableEntry(weight, result, attributes, weightMods, parameters, expressions, limits, forms,
                false);
    }

    private WeightTableEntry(int baseWeight, EvaluatableString result, Attributes attributes, WeightMods weightMods,
                             Set<Parameter> parameters, Expressions expressions, Limits limits,
                             Map<String, String> forms, boolean fallback) {
        super(result, parameters, attributes, expressions, limits, forms);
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
                return DiceExpression.truthy(context.random().evalExpression(condition, context.variables()));
            } catch (VariableNotInContextException e) {
                return false;
            }
        }));
    }

}
