package se.eris.rrpg.remoterpg.generator.engine;

import se.eris.rrpg.remoterpg.generator.VariableContext;

/**
 * The state shared by everything rolled during one roll. Note that {@link Parameters}, {@link UsedLimits} and the
 * {@link RollBudget} are mutable: what is rolled first changes what can be rolled after.
 */
public record RollContext(Evaluator random, Parameters parameters, UsedLimits usedLimits, VariableContext variables,
                          RollBudget budget) {

    public static RollContext of(Evaluator random, Parameters parameters) {
        return of(random, parameters, VariableContext.newInstance());
    }

    public static RollContext of(Evaluator random, Parameters parameters, VariableContext variables) {
        return new RollContext(random, parameters, new UsedLimits(), variables, new RollBudget());
    }

    /** One roll of a request whose rolls share {@code output} (see {@link RollBudget.Output}). */
    public static RollContext of(Evaluator random, Parameters parameters, VariableContext variables,
                                 RollBudget.Output output) {
        return new RollContext(random, parameters, new UsedLimits(), variables, new RollBudget(output));
    }
}
