package se.eris.rrpg.remoterpg.service;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.dice.DiceNotation;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.CombatDeck;
import se.eris.rrpg.remoterpg.domain.InitiativeRules;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.dto.CharacterSheetDto;
import se.eris.rrpg.remoterpg.generator.ValidatingVariableContext;
import se.eris.rrpg.remoterpg.generator.VariableContext;
import se.eris.rrpg.remoterpg.generator.engine.DiceExpression;
import se.eris.rrpg.remoterpg.generator.engine.DiceRecord;
import se.eris.rrpg.remoterpg.generator.engine.RollBudget;
import se.eris.rrpg.remoterpg.repository.CharacterSheetRepository;

import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.function.Function;
import java.util.function.IntUnaryOperator;
import java.util.function.Supplier;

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
    Rolled roll(SheetCampaign campaign, InitiativeRules rules, Token token, boolean surprised) {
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

    private Rolled rolled(Attempt attempt, String problem, List<Double> ties, String formula) {
        return new Rolled(attempt.value(), problem, ties, tieRoll(), formula, attempt.dice());
    }

    private List<Double> ties(InitiativeRules rules, VariableContext variables) {
        List<Double> ties = new ArrayList<>(rules.ties().size());
        for (String tie : rules.ties()) {
            Double value;
            try {
                value = Double.parseDouble(DiceExpression.evaluate(tie, random, variables.child()).strip());
            } catch (IllegalArgumentException | IllegalStateException e) {
                value = null;
            }
            ties.add(value);
        }
        return ties;
    }

    /** What working out a formula gave: a value with its dice, or the problem. */
    private record Attempt(Integer value, String problem, DiceNotation.RolledRoll dice) {
    }

    private Attempt attempt(String formula, VariableContext variables) {
        Dice dice = new Dice(random);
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
    private VariableContext variables(SheetCampaign campaign, Token token) {
        Optional<CharacterSheet> sheet = token.getCharacterId() == null ? Optional.empty()
                : sheets.findIn(campaign.session().getId(), token.getCharacterId());
        if (sheet.isEmpty()) {
            return null;
        }
        VariableContext own = DerivedValues.variables(campaign.stats(), campaign.fields(), sheet.get());
        return new WithDerived(own, memoized(() -> derived(projection.derivedValues(campaign, sheet.get()))));
    }

    /** The derived values that were worked out, by the names a formula reads them by: numbers as numbers. */
    static Map<String, Object> derived(List<CharacterSheetDto.Value> values) {
        Map<String, Object> byName = new HashMap<>();
        for (CharacterSheetDto.Value v : values) {
            if (v.value() == null) {
                continue;
            }
            Object value;
            try {
                value = Double.parseDouble(v.value().strip());
            } catch (NumberFormatException e) {
                value = v.value();
            }
            byName.putIfAbsent(variableName(v.name()), value);
        }
        return byName;
    }

    /** The name a formula reads a derived value by: its name with each run of spaces written as {@code _}. */
    static String variableName(String derivedName) {
        return derivedName.strip().replaceAll("\\s+", "_");
    }

    private static <T> Supplier<T> memoized(Supplier<T> supplier) {
        return new Supplier<>() {
            private T value;

            @Override
            public T get() {
                if (value == null) {
                    value = supplier.get();
                }
                return value;
            }
        };
    }

    /** A sheet's stats and attributes, and then its derived values, worked out when first read. */
    private static final class WithDerived extends VariableContext {

        private final VariableContext sheet;
        private final Supplier<Map<String, Object>> derived;

        WithDerived(VariableContext sheet, Supplier<Map<String, Object>> derived) {
            this.sheet = sheet;
            this.derived = derived;
        }

        @Override
        public Optional<Object> get(String variable) {
            return read(variable, super::get, sheet::get);
        }

        @Override
        public Optional<Object> find(String variable) {
            return read(variable, super::find, sheet::find);
        }

        private Optional<Object> read(String variable, Function<String, Optional<Object>> own,
                                      Function<String, Optional<Object>> ofSheet) {
            Optional<Object> value = own.apply(variable);
            if (value.isEmpty()) {
                value = ofSheet.apply(variable);
            }
            return value.isPresent() ? value : Optional.ofNullable(derived.get().get(variable));
        }
    }

    /** The dice an expression rolls, kept in the order rolled, without those it dropped. */
    private static final class Dice implements DiceRecord {

        private final IntUnaryOperator random;
        /** Each die: its sides and face. */
        private final List<int[]> rolled = new ArrayList<>();

        Dice(IntUnaryOperator random) {
            this.random = random;
        }

        @Override
        public int applyAsInt(int sides) {
            int face = random.applyAsInt(sides);
            rolled.add(new int[]{sides, face});
            return face;
        }

        @Override
        public void dropped(int sides, int face) {
            for (int i = rolled.size() - 1; i >= 0; i--) {
                if (rolled.get(i)[0] == sides && rolled.get(i)[1] == face) {
                    rolled.remove(i);
                    return;
                }
            }
        }

        /**
         * The dice as the dice log shows a roll: those of each number of sides together, in the order first rolled,
         * then what the rest of the formula added to make the {@code total}; just the total when no dice were rolled.
         */
        DiceNotation.RolledRoll shown(int total) {
            Map<Integer, List<Integer>> bySides = new LinkedHashMap<>();
            rolled.forEach(die -> bySides.computeIfAbsent(die[0], _ -> new ArrayList<>()).add(die[1]));
            List<DiceNotation.RolledTerm> terms = new ArrayList<>();
            int sum = 0;
            for (Map.Entry<Integer, List<Integer>> dice : bySides.entrySet()) {
                int value = dice.getValue().stream().mapToInt(Integer::intValue).sum();
                terms.add(new DiceNotation.RolledTerm(1, dice.getValue().size(), dice.getKey(),
                        List.copyOf(dice.getValue()), value));
                sum += value;
            }
            int rest = total - sum;
            if (rest != 0 || terms.isEmpty()) {
                terms.add(new DiceNotation.RolledTerm(rest < 0 ? -1 : 1, 0, 0, List.of(), rest));
            }
            return new DiceNotation.RolledRoll(List.of(new DiceNotation.RolledPart(null, terms, total)), total);
        }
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
        if (formula.length() > InitiativeRules.MAX_FORMULA) {
            throw new IllegalArgumentException("%s can be at most %d characters"
                    .formatted(what, InitiativeRules.MAX_FORMULA));
        }
        SampleSheet sheet = new SampleSheet();
        String result;
        try {
            result = DiceExpression.evaluate(formula, sides -> 1, sheet);
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException(what + ": " + e.getMessage(), e);
        }
        for (String read : sheet.missingVariables()) {
            if (!names.contains(read)) {
                throw new IllegalArgumentException(names.isEmpty()
                        ? "%s reads %s, which a PC/NPC without a sheet does not have".formatted(what, read)
                        : "%s: there is no stat, attribute or derived value %s".formatted(what, read));
            }
        }
        for (String read : sheet.optionalVariables()) {
            if (!names.isEmpty() && !names.contains(read)) {
                throw new IllegalArgumentException("%s: there is no stat, attribute or derived value %s"
                        .formatted(what, read));
            }
        }
        try {
            Double.parseDouble(result.strip());
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException("%s gives '%s', which is not a number".formatted(what, result), e);
        }
    }

    /** Every name reads 10 while checking a formula, and is noted; one read with a fallback is not set. */
    private static final class SampleSheet extends ValidatingVariableContext {

        @Override
        public Optional<Object> get(String variable) {
            super.get(variable);
            return Optional.of(10.0);
        }
    }

    /** The names an initiative formula may read: the stats' abbreviations, the attributes' keys, the derived values. */
    static Set<String> names(Set<String> statsAndAttributes, List<String> derivedNames) {
        Set<String> names = new HashSet<>(statsAndAttributes);
        derivedNames.forEach(name -> names.add(variableName(name)));
        return names;
    }
}
