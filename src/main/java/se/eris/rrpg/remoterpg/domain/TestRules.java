package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import lombok.With;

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
 * what the formula added (a natural 20), and {@code $target}.
 *
 * @param skillRoll   what is rolled for a skill (default {@code d100})
 * @param skillTarget what a skill's roll is judged against; blank: nothing, its total is what it says (default
 *                    {@code $value})
 * @param statRoll    what is rolled for a stat (default {@code d100})
 * @param statTarget  what a stat's roll is judged against; blank: nothing (default {@code $value * 5})
 * @param compare     whether a roll succeeds at most or at least at its target (default {@link Compare#AT_MOST})
 * @param levels      the results beyond a plain success or failure, such as a critical or a fumble, the first whose
 *                    condition holds being the result, at most {@link #MAX_LEVELS} (default none)
 */
@With
@JsonIgnoreProperties(ignoreUnknown = true)
public record TestRules(String skillRoll, String skillTarget, String statRoll, String statTarget, Compare compare,
                        List<Level> levels) {

    /** The most levels the rules may have. */
    public static final int MAX_LEVELS = 10;
    /** The longest a formula or a condition may be. */
    public static final int MAX_FORMULA = 500;
    /** The longest a level's name may be. */
    public static final int MAX_LEVEL_NAME = 40;

    /** The rules with every option at its default: d100 under the skill, or under five times the stat. */
    public static final TestRules DEFAULT = new TestRules(null, null, null, null, null, null);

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
        public String operator() {
            return this == AT_MOST ? "<=" : ">=";
        }
    }

    /**
     * A result named beyond success and failure: {@code name} when {@code when} holds, a success, a failure or
     * (null {@code success}) just a mark, such as a natural 20 of a roll without a target.
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Level(String name, String when, Boolean success) {

        public Level {
            name = name == null ? "" : name.strip();
            when = when == null ? "" : when.strip();
        }
    }

    public TestRules {
        skillRoll = orDefault(skillRoll, "d100");
        skillTarget = skillTarget == null ? "$value" : skillTarget.strip();
        statRoll = orDefault(statRoll, "d100");
        statTarget = statTarget == null ? "$value * 5" : statTarget.strip();
        compare = compare == null ? Compare.AT_MOST : compare;
        levels = levels == null ? List.of() : levels.stream().filter(Objects::nonNull).toList();
    }

    private static String orDefault(String formula, String fallback) {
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
}
