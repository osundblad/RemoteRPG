package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.dice.DiceNotation;
import se.eris.rrpg.remoterpg.domain.TestRules;
import se.eris.rrpg.remoterpg.generator.VariableContext;
import se.eris.rrpg.remoterpg.generator.engine.DiceExpression;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.function.IntUnaryOperator;

/**
 * Rolls and judges a test of a skill or a stat by the campaign's {@link TestRules}: the roll's formula, what it is
 * judged against, and the first of the levels whose condition holds.
 */
final class SheetTests {

    /** What a level's condition may read besides the sheet: the roll, its dice, the target, the value and the modifier. */
    private static final Set<String> LEVEL_NAMES = Set.of("roll", "dice", "target", "value", "mod");

    private SheetTests() {
    }

    /**
     * Rolls the test of a skill or a {@code stat} of this {@code value} against the sheet's {@code variables}, as the
     * dice log shows it: the dice and what the formula added, compared with the target when there is one, with its
     * success (none without a target) and the level it reached. Rolled as hard as the rules' first difficulty, without
     * a modifier.
     *
     * @throws IllegalArgumentException when a formula cannot be worked out, or does not give a number
     */
    static DiceNotation.RolledRoll roll(TestRules rules, boolean stat, int value, VariableContext variables,
                                        IntUnaryOperator random) {
        return roll(rules, stat, value, rules.difficulty(null), 0, variables, random);
    }

    /**
     * Rolls the test as {@link #roll(TestRules, boolean, int, VariableContext, IntUnaryOperator)} does, as hard as
     * {@code difficulty} says (null: as the targets say) and with the roller's modifier {@code mod} ({@code $mod}).
     * The difficulty's first roll, when it has one, comes first in the dice log, and the test is rolled only when it
     * succeeds; the confirmation of a level comes after the test, labeled with the level's name.
     *
     * @throws IllegalArgumentException when a formula cannot be worked out, or does not give a number
     */
    static DiceNotation.@NonNull RolledRoll roll(TestRules rules, boolean stat, int value,
                                                 TestRules.@Nullable Difficulty difficulty, int mod,
                                                 VariableContext variables, IntUnaryOperator random) {
        VariableContext withValue = variables.child();
        withValue.put("value", (double) value);
        withValue.put("mod", (double) mod);
        List<DiceNotation.RolledPart> parts = new ArrayList<>();
        if (difficulty != null && difficulty.first() != null) {
            Checked first = check(rules, difficulty.name(), difficulty.first(), withValue, random);
            parts.add(first.part());
            if (!first.succeeded()) {
                return new DiceNotation.RolledRoll(parts, first.part().total(), false, null, null);
            }
        }

        SheetFormulas.Dice dice = new SheetFormulas.Dice(random);
        int total = whole("The roll", DiceExpression.evaluate(rules.roll(stat), dice, withValue.child()));
        String targetFormula = rules.target(stat);
        Integer target = targetFormula.isEmpty() ? null
                : whole("The target", evaluate(targetFormula, random, withValue.child()));
        if (difficulty != null && !difficulty.target().isEmpty()) {
            VariableContext withTarget = withValue.child();
            if (target != null) {
                withTarget.put("target", (double) target);
            }
            target = whole("The difficulty " + difficulty.name(),
                    evaluate(difficulty.target(), random, withTarget));
        }

        VariableContext judged = withValue.child();
        judged.put("roll", (double) total);
        judged.put("dice", (double) dice.sum());
        if (target != null) {
            judged.put("target", (double) target);
        }
        Boolean success = target == null ? null : rules.compare().succeeds(total, target);
        String level = null;
        List<DiceNotation.RolledPart> confirmations = new ArrayList<>();
        for (TestRules.Level candidate : rules.levels()) {
            if (!DiceExpression.truthy(evaluate(candidate.when(), random, judged.child()).strip())) {
                continue;
            }
            if (candidate.confirm() != null) {
                Checked confirmation = check(rules, candidate.name(), candidate.confirm(), judged, random);
                confirmations.add(confirmation.part());
                if (confirmation.succeeded() != (candidate.confirmedBy() == TestRules.ConfirmedBy.SUCCESS)) {
                    continue;
                }
            }
            level = candidate.name().isEmpty() ? null : candidate.name();
            if (candidate.success() != null) {
                success = candidate.success();
            }
            break;
        }

        DiceNotation.RolledPart shown = dice.shownPart(total);
        parts.add(new DiceNotation.RolledPart(null, shown.terms(), total, compared(rules, target), false));
        parts.addAll(confirmations);
        return new DiceNotation.RolledRoll(parts, total, success, null, level);
    }

    /** A check rolled: as the dice log shows it, and whether it succeeded against its target. */
    private record Checked(DiceNotation.RolledPart part, boolean succeeded) {
    }

    /** Rolls {@code check} against its target as the test is judged, shown in the dice log labeled {@code label}. */
    private static @NonNull Checked check(TestRules rules, String label, TestRules.Check check,
                                          VariableContext variables, IntUnaryOperator random) {
        SheetFormulas.Dice dice = new SheetFormulas.Dice(random);
        String what = label.isEmpty() ? "The confirmation" : label;
        int total = whole(what, DiceExpression.evaluate(check.roll(), dice, variables.child()));
        int target = whole(what + "'s target", evaluate(check.target(), random, variables.child()));
        DiceNotation.RolledPart shown = dice.shownPart(total);
        return new Checked(new DiceNotation.RolledPart(label.isEmpty() ? null : label, shown.terms(), total,
                compared(rules, target), false), rules.compare().succeeds(total, target));
    }

    /** What a roll is compared with in the dice log: nothing without a target. */
    private static DiceNotation.@Nullable Compared compared(TestRules rules, @Nullable Integer target) {
        return target == null ? null : new DiceNotation.Compared(rules.compare().operator(),
                List.of(new DiceNotation.RolledTerm(1, 0, 0, List.of(), target)), target);
    }

    /** Works out a formula whose dice the dice log does not show. */
    private static String evaluate(String formula, IntUnaryOperator random, VariableContext variables) {
        return DiceExpression.evaluate(formula, new SheetFormulas.Dice(random), variables);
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
     * formula and condition must work out to a number reading only those and what it is given; each level must have a
     * condition, and a name unless it decides the success; each difficulty a name of its own; and there are at most
     * {@link TestRules#MAX_LEVELS} levels and {@link TestRules#MAX_DIFFICULTIES} difficulties.
     *
     * @throws IllegalArgumentException with what is wrong
     */
    static void validate(TestRules rules, Set<String> names) {
        if (rules.levels().size() > TestRules.MAX_LEVELS) {
            throw new IllegalArgumentException("Tests have at most %d levels".formatted(TestRules.MAX_LEVELS));
        }
        if (rules.difficulties().size() > TestRules.MAX_DIFFICULTIES) {
            throw new IllegalArgumentException("Tests have at most %d difficulties"
                    .formatted(TestRules.MAX_DIFFICULTIES));
        }
        Set<String> withValue = new HashSet<>(names);
        withValue.add("value");
        withValue.add("mod");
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
            String what = level.name().isEmpty() ? "A level without a name" : "The level " + level.name();
            if (level.name().isEmpty() && level.success() == null) {
                throw new IllegalArgumentException("A level without a name must say whether the roll succeeds");
            }
            checkName(level.name(), "level");
            if (level.when().isEmpty()) {
                throw new IllegalArgumentException(what + " needs a condition");
            }
            check(what, level.when(), forLevels);
            if (level.confirm() != null) {
                checkRoll(what + "'s confirmation", level.confirm(), forLevels);
            }
        }
        Set<String> difficultyNames = new HashSet<>();
        Set<String> withTarget = new HashSet<>(withValue);
        withTarget.add("target");
        for (TestRules.Difficulty difficulty : rules.difficulties()) {
            if (difficulty.name().isEmpty()) {
                throw new IllegalArgumentException("Every difficulty needs a name");
            }
            checkName(difficulty.name(), "difficulty");
            if (!difficultyNames.add(difficulty.name().toLowerCase(Locale.ROOT))) {
                throw new IllegalArgumentException("There are two difficulties called " + difficulty.name());
            }
            if (!difficulty.target().isEmpty()) {
                check("The difficulty " + difficulty.name(), difficulty.target(), withTarget);
            }
            if (difficulty.first() != null) {
                checkRoll("The difficulty " + difficulty.name() + "'s first roll", difficulty.first(), withValue);
            }
        }
    }

    private static void checkName(String name, String of) {
        if (name.length() > TestRules.MAX_LEVEL_NAME) {
            throw new IllegalArgumentException("A %s's name can be at most %d characters"
                    .formatted(of, TestRules.MAX_LEVEL_NAME));
        }
    }

    /** Checks a roll of its own: its roll and its target, both needed. */
    private static void checkRoll(String what, TestRules.Check check, Set<String> names) {
        if (check.roll().isEmpty() || check.target().isEmpty()) {
            throw new IllegalArgumentException(what + " needs a roll and a target");
        }
        check(what, check.roll(), names);
        check(what + "'s target", check.target(), names);
    }

    private static void check(String what, String formula, Set<String> names) {
        SheetFormulas.check(what, formula, names, TestRules.MAX_FORMULA);
    }
}
