package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import lombok.With;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.util.List;
import java.util.Objects;

/**
 * How a campaign rolls the tests a PC/NPC's sheet rolls when a skill or a stat on it is clicked, and how it judges
 * them: kept with its other rules ({@link CampaignRules#tests()}). An option that is missing (null, e.g. one added
 * after the rules were saved) gets its default here, so none is ever null.
 * <p>
 * The formulas are expressions like the initiative's (see {@link InitiativeRules}): they may roll dice, and they read
 * the sheet's stats, attributes and derived values, and {@code $value}, the value of the skill or stat rolled. A
 * level's condition also reads {@code $roll}, what the roll came to, {@code $dice}, what its dice came to without
 * what the formula added (a natural 20), and {@code $target}. Every formula also reads {@code $mod}, the modifier the
 * roller gave the roll (0 unless given), for the rules to add where their game adds it.
 *
 * @param skillRoll   what is rolled for a skill (default {@code d100})
 * @param skillTarget what a skill's roll is judged against; blank: nothing, its total is what it says (default
 *                    {@code $value})
 * @param statRoll    what is rolled for a stat (default {@code d100})
 * @param statTarget  what a stat's roll is judged against; blank: nothing (default {@code $value * 5})
 * @param compare     whether a roll succeeds at most or at least at its target (default {@link Compare#AT_MOST})
 * @param levels      the results beyond a plain success or failure, such as a critical or a fumble, the first whose
 *                    condition holds being the result, at most {@link #MAX_LEVELS} (default none)
 * @param difficulties how hard a roll may be, chosen when it is rolled, the first being the one used unless another is
 *                    chosen, at most {@link #MAX_DIFFICULTIES} (default none: every roll as the targets say)
 */
@With
@JsonIgnoreProperties(ignoreUnknown = true)
public record TestRules(String skillRoll, String skillTarget, String statRoll, String statTarget, Compare compare,
                        List<Level> levels, List<Difficulty> difficulties) {

    /** The most levels the rules may have. */
    public static final int MAX_LEVELS = 10;
    /** The most difficulties the rules may have. */
    public static final int MAX_DIFFICULTIES = 10;
    /** The longest a formula or a condition may be. */
    public static final int MAX_FORMULA = 500;
    /** The longest a level's name may be. */
    public static final int MAX_LEVEL_NAME = 40;

    /** The rules with every option at its default: d100 under the skill, or under five times the stat. */
    public static final TestRules DEFAULT = new TestRules(null, null, null, null, null, null, null);

    /** Whether a roll succeeds at most or at least at its target. */
    public enum Compare {
        /** At most the target: rolled under, as in BRP, RuneQuest and Drakar och Demoner. */
        AT_MOST,
        /** At least the target: met or beaten, as a d20 against a difficulty. */
        AT_LEAST;

        /** Whether {@code roll} succeeds against {@code target}. */
        public boolean succeeds(int roll, int target) {
            return this == AT_MOST ? roll <= target : roll >= target;
        }

        /** How the dice log shows the comparison. */
        public @NonNull String operator() {
            return this == AT_MOST ? "<=" : ">=";
        }
    }

    /**
     * A result named beyond success and failure: {@code name} when {@code when} holds, a success, a failure or
     * (null {@code success}) just a mark, such as a natural 20 of a roll without a target. A level without a name only
     * decides the success, such as a 1 that always succeeds. With a {@code confirm} roll, the level is the result only
     * when that roll succeeds, or fails, as {@code confirmedBy} says (Drakar och Demoner's perfect roll: a 1, then a
     * roll under the skill); when it does not, the next levels are tried.
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Level(String name, String when, Boolean success, Check confirm, ConfirmedBy confirmedBy) {

        public Level {
            name = name == null ? "" : name.strip();
            when = when == null ? "" : when.strip();
            confirmedBy = confirmedBy == null ? ConfirmedBy.SUCCESS : confirmedBy;
        }

        /** A level without a confirmation. */
        public Level(String name, String when, Boolean success) {
            this(name, when, success, null, null);
        }
    }

    /** Whether a level's confirmation confirms it by succeeding or by failing. */
    public enum ConfirmedBy {
        /** The confirmation succeeds: a perfect roll. */
        SUCCESS,
        /** The confirmation fails: a fumble. */
        FAILURE
    }

    /**
     * A roll of its own judged against a target, as the test is ({@link TestRules#compare()}): a level's confirmation, or
     * what a difficulty rolls first. Its formulas read what the formulas of the test read, and {@code $roll},
     * {@code $dice} and {@code $target} when the test has been rolled.
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Check(String roll, String target) {

        public Check {
            roll = roll == null ? "" : roll.strip();
            target = target == null ? "" : target.strip();
        }
    }

    /**
     * How hard a roll is, chosen when it is rolled: {@code name}, the target it is judged against instead of the test's
     * own ({@code target}, which also reads {@code $target}, the test's own target; blank: the test's own), and what
     * must be rolled {@code first} for the test to be rolled at all (Drakar och Demoner's critical: a 1 first), the
     * test failing when that fails.
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Difficulty(String name, String target, Check first) {

        public Difficulty {
            name = name == null ? "" : name.strip();
            target = target == null ? "" : target.strip();
        }
    }

    /** Rules without difficulties. */
    public TestRules(String skillRoll, String skillTarget, String statRoll, String statTarget, Compare compare,
                     List<Level> levels) {
        this(skillRoll, skillTarget, statRoll, statTarget, compare, levels, null);
    }

    public TestRules {
        skillRoll = orDefault(skillRoll, "d100");
        skillTarget = skillTarget == null ? "$value" : skillTarget.strip();
        statRoll = orDefault(statRoll, "d100");
        statTarget = statTarget == null ? "$value * 5" : statTarget.strip();
        compare = compare == null ? Compare.AT_MOST : compare;
        levels = levels == null ? List.of() : levels.stream().filter(Objects::nonNull).toList();
        difficulties = difficulties == null ? List.of()
                : difficulties.stream().filter(Objects::nonNull).toList();
    }

    private static String orDefault(@Nullable String formula, String fallback) {
        return formula == null || formula.isBlank() ? fallback : formula.strip();
    }

    /** What is rolled for a skill, or for a stat. */
    public String roll(boolean stat) {
        return stat ? statRoll : skillRoll;
    }

    /** What the roll of a skill, or of a stat, is judged against; blank for nothing. */
    public String target(boolean stat) {
        return stat ? statTarget : skillTarget;
    }

    /**
     * The difficulty called {@code name} (ignoring case), the first when it is null or blank, or null when the rules
     * have none.
     *
     * @throws IllegalArgumentException when the rules have no difficulty of that name
     */
    public @Nullable Difficulty difficulty(@Nullable String name) {
        if (name == null || name.isBlank()) {
            return difficulties.isEmpty() ? null : difficulties.getFirst();
        }
        return difficulties.stream().filter(d -> d.name().equalsIgnoreCase(name.strip())).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("There is no difficulty " + name.strip()));
    }
}
