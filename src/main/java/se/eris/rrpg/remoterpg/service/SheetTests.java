package se.eris.rrpg.remoterpg.service;

import se.eris.rrpg.remoterpg.dice.DiceNotation;
import se.eris.rrpg.remoterpg.domain.TestRules;
import se.eris.rrpg.remoterpg.generator.VariableContext;
import se.eris.rrpg.remoterpg.generator.engine.DiceExpression;

import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.function.IntUnaryOperator;

/**
 * Rolls and judges a test of a skill or a stat by the campaign's {@link TestRules}: the roll's formula, what it is
 * judged against, and the first of the levels whose condition holds.
 */
final class SheetTests {

    /** What a level's condition may read besides the sheet: the roll, its dice, the target and the value. */
    private static final Set<String> LEVEL_NAMES = Set.of("roll", "dice", "target", "value");

    private SheetTests() {
    }

    /**
     * Rolls the test of a skill or a {@code stat} of this {@code value} against the sheet's {@code variables}, as the
     * dice log shows it: the dice and what the formula added, compared with the target when there is one, with its
     * success (none without a target) and the level it reached.
     *
     * @throws IllegalArgumentException when a formula cannot be worked out, or does not give a number
     */
    static DiceNotation.RolledRoll roll(TestRules rules, boolean stat, int value, VariableContext variables,
                                        IntUnaryOperator random) {
        VariableContext withValue = variables.child();
        withValue.put("value", (double) value);
        SheetFormulas.Dice dice = new SheetFormulas.Dice(random);
        int total = whole("The roll", DiceExpression.evaluate(rules.roll(stat), dice, withValue.child()));
        String targetFormula = rules.target(stat);
        Integer target = targetFormula.isEmpty() ? null
                : whole("The target", DiceExpression.evaluate(targetFormula, random, withValue.child()));

        VariableContext judged = withValue.child();
        judged.put("roll", (double) total);
        judged.put("dice", (double) dice.sum());
        if (target != null) {
            judged.put("target", (double) target);
        }
        Boolean success = target == null ? null : rules.compare().succeeds(total, target);
        String level = null;
        for (TestRules.Level candidate : rules.levels()) {
            if (DiceExpression.truthy(DiceExpression.evaluate(candidate.when(), random, judged.child()).strip())) {
                level = candidate.name();
                if (candidate.success() != null) {
                    success = candidate.success();
                }
                break;
            }
        }

        DiceNotation.RolledPart shown = dice.shownPart(total);
        DiceNotation.Compared compared = target == null ? null : new DiceNotation.Compared(rules.compare().operator(),
                List.of(new DiceNotation.RolledTerm(1, 0, 0, List.of(), target)), target);
        DiceNotation.RolledPart part = new DiceNotation.RolledPart(null, shown.terms(), total, compared, false);
        return new DiceNotation.RolledRoll(List.of(part), total, success, null, level);
    }

    private static int whole(String what, String result) {
        try {
            return (int) Math.floor(Double.parseDouble(result.strip()));
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException("%s gives '%s', which is not a number".formatted(what, result), e);
        }
    }

    /**
     * Checks the rules against the names the campaign's sheets have ({@code names}, as formulas read them): each
     * formula and condition must work out to a number reading only those and what it is given, each level must have a
     * name and a condition, and there are at most {@link TestRules#MAX_LEVELS} levels.
     *
     * @throws IllegalArgumentException with what is wrong
     */
    static void validate(TestRules rules, Set<String> names) {
        if (rules.levels().size() > TestRules.MAX_LEVELS) {
            throw new IllegalArgumentException("Tests have at most %d levels".formatted(TestRules.MAX_LEVELS));
        }
        Set<String> withValue = new HashSet<>(names);
        withValue.add("value");
        check("The skill roll", rules.skillRoll(), withValue);
        check("The stat roll", rules.statRoll(), withValue);
        if (!rules.skillTarget().isEmpty()) {
            check("The skill target", rules.skillTarget(), withValue);
        }
        if (!rules.statTarget().isEmpty()) {
            check("The stat target", rules.statTarget(), withValue);
        }
        Set<String> forLevels = new HashSet<>(names);
        forLevels.addAll(LEVEL_NAMES);
        for (TestRules.Level level : rules.levels()) {
            if (level.name().isEmpty()) {
                throw new IllegalArgumentException("Every level needs a name");
            }
            if (level.name().length() > TestRules.MAX_LEVEL_NAME) {
                throw new IllegalArgumentException("A level's name can be at most %d characters"
                        .formatted(TestRules.MAX_LEVEL_NAME));
            }
            if (level.when().isEmpty()) {
                throw new IllegalArgumentException("The level %s needs a condition".formatted(level.name()));
            }
            check("The level " + level.name(), level.when(), forLevels);
        }
    }

    private static void check(String what, String formula, Set<String> names) {
        SheetFormulas.check(what, formula, names, TestRules.MAX_FORMULA);
    }
}
