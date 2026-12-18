package se.eris.rrpg.remoterpg.generator.engine;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.generator.VariableContext;

/**
 * The state shared by everything rolled during one roll. Note that {@link Parameters}, {@link UsedLimits}, the
 * {@link RollBudget} and the {@link FormsToRoll} are mutable: what is rolled first changes what can be rolled after.
 */
public record RollContext(Evaluator random, Parameters parameters, UsedLimits usedLimits, VariableContext variables,
                          RollBudget budget, FormsToRoll forms) {

    /**
     * This context, with {@code $[table]} in its expressions rolled by {@code tables}: for the row of a table being
     * rolled, whose {@code ${...}} can roll a table as its result can. Everything else is shared with this context.
     */
    public @NonNull RollContext withTables(DiceExpression.TableRoller tables) {
        return new RollContext(new TableRolling(random, tables), parameters, usedLimits, variables, budget, forms);
    }

    /** An evaluator whose expressions roll the tables of their {@code $[...]} with {@code tables}. */
    private record TableRolling(Evaluator evaluator, DiceExpression.TableRoller tables) implements Evaluator {

        @Override
        public int random(int range) {
            return evaluator.random(range);
        }

        @Override
        public String evalExpression(String expression, VariableContext variables) {
            return evaluator.evalExpression(expression, variables, tables);
        }

        @Override
        public String evalExpression(String expression, VariableContext variables, DiceExpression.TableRoller other) {
            return evaluator.evalExpression(expression, variables, other);
        }
    }

    public static RollContext of(Evaluator random, Parameters parameters) {
        return of(random, parameters, VariableContext.newInstance());
    }

    public static RollContext of(Evaluator random, Parameters parameters, VariableContext variables) {
        return of(random, parameters, variables, new RollBudget.Output());
    }

    /**
     * One roll of a request whose rolls share {@code output} (see {@link RollBudget.Output}); its expressions are worked
     * out within the request's time limit (see {@link RollBudget.Output#timed}).
     */
    public static RollContext of(Evaluator random, Parameters parameters, VariableContext variables,
                                 RollBudget.Output output) {
        return of(random, parameters, variables, output, FormsToRoll.ignored());
    }

    /** As {@link #of(Evaluator, Parameters, VariableContext, RollBudget.Output)}, collecting the forms to fill in. */
    public static @NonNull RollContext of(Evaluator random, Parameters parameters, VariableContext variables,
                                          RollBudget.Output output, FormsToRoll forms) {
        return new RollContext(output.timed(random), parameters, new UsedLimits(), variables, new RollBudget(output),
                forms);
    }
}
