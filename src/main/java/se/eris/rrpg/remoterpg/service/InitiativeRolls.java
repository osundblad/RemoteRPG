package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.dice.DiceNotation;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.CombatDeck;
import se.eris.rrpg.remoterpg.domain.InitiativeRules;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.generator.VariableContext;
import se.eris.rrpg.remoterpg.generator.engine.DiceExpression;
import se.eris.rrpg.remoterpg.generator.engine.RollBudget;
import se.eris.rrpg.remoterpg.repository.CharacterSheetRepository;

import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.function.IntUnaryOperator;

/**
 * Rolls the initiative values of a fight: the rules' formula against the PC/NPC's sheet, which it reads as derived
 * values read it (the stats by abbreviation, the attributes by key) and also by the sheet's derived values that are
 * numbers, by name with spaces written as {@code _} ({@code $dexmod}, {@code $Dex_mod}). A PC/NPC without a sheet, or
 * whose sheet the formula cannot be worked out for, gets the rules' formula without a sheet; when that is blank, or
 * fails too, its value is to be typed, and the problem says why. Every die rolled is kept, to show in the dice log.
 */
@Component
class InitiativeRolls {

    /** The values an entry may have, either way from 0. */
    static final int MAX_VALUE = 9_999;
    /** The longest problem kept with an entry: it may tell what a formula gave instead of a number. */
    static final int MAX_PROBLEM = 200;
    /** The numbers drawn for the rule "roll again", from 1 to this. */
    private static final int TIE_ROLL = 1_000_000;

    private final CharacterSheetRepository sheets;
    private final SheetProjection projection;
    private final IntUnaryOperator random;

    @Autowired
    InitiativeRolls(CharacterSheetRepository sheets, SheetProjection projection) {
        this(sheets, projection, secure());
    }

    /** With these dice, for tests. */
    InitiativeRolls(CharacterSheetRepository sheets, SheetProjection projection, IntUnaryOperator random) {
        this.sheets = sheets;
        this.projection = projection;
        this.random = random;
    }

    private static IntUnaryOperator secure() {
        SecureRandom secure = new SecureRandom();
        return sides -> secure.nextInt(sides) + 1;
    }

    /**
     * A value rolled for a PC/NPC: the {@code value}, or null with the {@code problem} that kept it from being rolled
     * (it is to be typed); a problem with a value tells that it was rolled without the sheet. {@code ties} are the
     * tie-breakers' results (null for one that could not be worked out), {@code formula} what was rolled and
     * {@code dice} the dice as the dice log shows them (null when nothing was rolled).
     */
    record Rolled(Integer value, String problem, List<Double> ties, int tieRoll, String formula,
                  DiceNotation.RolledRoll dice) {
    }

    /**
     * Rolls the value of a PC/NPC by its token, with the surprised formula when it is {@code surprised} in the first
     * round. The sheets of a command share the campaign's time limit for derived values ({@link SheetCampaign}).
     */
    @NonNull Rolled roll(SheetCampaign campaign, InitiativeRules rules, Token token, boolean surprised) {
        VariableContext variables = variables(campaign, token);
        String problem = null;
        if (variables != null) {
            String formula = rules.formulaFor(surprised);
            Attempt attempt = attempt(formula, variables);
            if (attempt.value() != null) {
                return rolled(attempt, null, ties(rules, variables), formula);
            }
            problem = attempt.problem();
        }
        if (!rules.withoutSheet().isEmpty()) {
            VariableContext none = VariableContext.newInstance();
            Attempt attempt = attempt(rules.withoutSheet(), none);
            if (attempt.value() != null) {
                return rolled(attempt, problem == null ? null : "Rolled without its sheet: " + problem,
                        ties(rules, none), rules.withoutSheet());
            }
            problem = problem == null ? attempt.problem() : problem;
        }
        return new Rolled(null, problem == null ? "It has no sheet: type its value" : problem, List.of(), tieRoll(),
                null, null);
    }

    /** The tie-breakers of a PC/NPC whose value was typed, from its sheet; none can be worked out without one. */
    List<Double> ties(SheetCampaign campaign, InitiativeRules rules, Token token) {
        VariableContext variables = variables(campaign, token);
        return ties(rules, variables == null ? VariableContext.newInstance() : variables);
    }

    /** A number for the rule "roll again", drawn with each value so that a tie is decided the same way every time. */
    int tieRoll() {
        return random.applyAsInt(TIE_ROLL);
    }

    /**
     * A count the rules work out for a PC/NPC by its sheet, such as its turns a round or the cards it draws: the
     * formula's result rounded down, from 1 to {@code max}; 1 when it has no sheet, or the formula cannot be worked
     * out for it.
     */
    int count(SheetCampaign campaign, Token token, String formula, int max) {
        if (formula.equals("1")) {
            return 1;
        }
        VariableContext variables = variables(campaign, token);
        Attempt attempt = attempt(formula, variables == null ? VariableContext.newInstance() : variables);
        return attempt.value() == null ? 1 : Math.clamp(attempt.value(), 1, max);
    }

    /** Draws cards from the fight's deck with these dice (see {@link InitiativeCards#draw}). */
    InitiativeCards.Drawn draw(CombatDeck deck, Collection<Integer> held, int count, InitiativeRules.Order order) {
        return InitiativeCards.draw(deck, held, count, order, random);
    }

    private @NonNull Rolled rolled(Attempt attempt, String problem, List<Double> ties, String formula) {
        return new Rolled(attempt.value(), problem, ties, tieRoll(), formula, attempt.dice());
    }

    private List<Double> ties(InitiativeRules rules, VariableContext variables) {
        List<Double> ties = new ArrayList<>(rules.ties().size());
        for (String tie : rules.ties()) {
            Double value;
            try {
                value = Double.parseDouble(DiceExpression.evaluate(tie, new SheetFormulas.Dice(random),
                        variables.child()).strip());
            } catch (IllegalArgumentException | IllegalStateException e) {
                value = null;
            }
            ties.add(value);
        }
        return ties;
    }

    /** What working out a formula gave: a value with its dice, or the problem, cut to {@link #MAX_PROBLEM}. */
    private record Attempt(Integer value, String problem, DiceNotation.RolledRoll dice) {

        private Attempt {
            problem = RollSize.cut(problem, MAX_PROBLEM);
        }
    }

    private @NonNull Attempt attempt(String formula, VariableContext variables) {
        SheetFormulas.Dice dice = new SheetFormulas.Dice(random);
        String result;
        try {
            result = DiceExpression.evaluate(formula, dice, variables.child());
        } catch (RollBudget.RollTooLargeException e) {
            return new Attempt(null, DerivedValues.NOT_IN_TIME, null);
        } catch (IllegalArgumentException | IllegalStateException e) {
            return new Attempt(null, e.getMessage(), null);
        }
        double number;
        try {
            number = Double.parseDouble(result.strip());
        } catch (NumberFormatException e) {
            return new Attempt(null, "'%s' is not a number".formatted(result), null);
        }
        if (!(Math.abs(number) <= MAX_VALUE)) {
            return new Attempt(null, "%s is not between -%d and %d".formatted(result, MAX_VALUE, MAX_VALUE), null);
        }
        int value = (int) Math.floor(number);
        return new Attempt(value, null, dice.shown(value));
    }

    /**
     * What a formula reads of the token's sheet; null when it has none. Its derived values are worked out only when
     * the formula reads a name the stats and attributes do not have.
     */
    private @Nullable VariableContext variables(SheetCampaign campaign, Token token) {
        Optional<CharacterSheet> sheet = token.getCharacterId() == null ? Optional.empty()
                : sheets.findIn(campaign.session().getId(), token.getCharacterId());
        if (sheet.isEmpty()) {
            return null;
        }
        return SheetFormulas.variables(projection, campaign, sheet.get());
    }

    /**
     * Checks the rules' formulas: each must work out to a number against a sheet whose stats, attributes and derived
     * values ({@code names}, as formulas read them) all are 10, reading nothing else; the formula without a sheet must
     * read nothing a PC/NPC without a sheet lacks, so only what it reads with a fallback.
     *
     * @throws IllegalArgumentException with what is wrong
     */
    static void validate(InitiativeRules rules, Set<String> names) {
        if (rules.ties().size() > InitiativeRules.MAX_TIES) {
            throw new IllegalArgumentException("Initiative has at most %d tie-breakers"
                    .formatted(InitiativeRules.MAX_TIES));
        }
        check("The formula", rules.formula(), names);
        if (!rules.withoutSheet().isEmpty()) {
            check("The formula without a sheet", rules.withoutSheet(), Set.of());
        }
        if (rules.surprisedFormula() != null) {
            check("The formula when surprised", rules.surprisedFormula(), names);
        }
        check("The cards drawn", rules.cardsDrawn(), names);
        check("The turns a round", rules.turns(), names);
        for (int i = 0; i < rules.ties().size(); i++) {
            check("Tie-breaker " + (i + 1), rules.ties().get(i), names);
        }
    }

    private static void check(String what, String formula, Set<String> names) {
        SheetFormulas.check(what, formula, names, InitiativeRules.MAX_FORMULA);
    }
}
