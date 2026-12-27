package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.dice.DiceNotation;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.dto.CharacterSheetDto;
import se.eris.rrpg.remoterpg.generator.ValidatingVariableContext;
import se.eris.rrpg.remoterpg.generator.VariableContext;
import se.eris.rrpg.remoterpg.generator.engine.DiceExpression;
import se.eris.rrpg.remoterpg.generator.engine.DiceRecord;
import se.eris.rrpg.remoterpg.generator.engine.DiceTerm;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.function.Function;
import java.util.function.IntUnaryOperator;
import java.util.function.Supplier;

/**
 * Formulas worked out against a PC/NPC's sheet, as the initiative and the tests rolled from a sheet have them: they
 * may roll dice, and read the sheet as derived values read it (the stats by abbreviation, the attributes by key) and
 * also by its derived values that are numbers, by name with spaces written as {@code _} ({@code $dexmod},
 * {@code $Dex_mod}).
 */
final class SheetFormulas {

    private SheetFormulas() {
    }

    /**
     * What a formula reads of a sheet. Its derived values are worked out only when the formula reads a name the stats
     * and attributes do not have. Reading one that was not worked out as the campaign's tables are too large fails with
     * that problem, also with a fallback, which is for what a sheet lacks.
     */
    static @NonNull VariableContext variables(SheetProjection projection, SheetCampaign campaign,
                                              CharacterSheet sheet) {
        VariableContext own = DerivedValues.variables(campaign.stats(), campaign.fields(), sheet);
        return new WithDerived(own, Suppliers.memoized(() -> Derived.of(projection.derivedValues(campaign, sheet))));
    }

    /** The derived values by the names a formula reads them by, and the problems of those it cannot be without. */
    private record Derived(Map<String, Object> values, Map<String, String> problems) {

        static @NonNull Derived of(List<CharacterSheetDto.Value> all) {
            Map<String, String> problems = new HashMap<>();
            all.stream().filter(DerivedValues::tooLarge)
                    .forEach(v -> problems.putIfAbsent(variableName(v.name()), v.error()));
            return new Derived(derived(all), problems);
        }

        Optional<Object> read(String variable) {
            Object value = values.get(variable);
            if (value == null && problems.containsKey(variable)) {
                throw new IllegalArgumentException(problems.get(variable));
            }
            return Optional.ofNullable(value);
        }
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
    static @NonNull String variableName(String derivedName) {
        return derivedName.strip().replaceAll("\\s+", "_");
    }

    /** The names a formula may read: the stats' abbreviations, the attributes' keys and the derived values. */
    static Set<String> names(Set<String> statsAndAttributes, List<String> derivedNames) {
        Set<String> names = new HashSet<>(statsAndAttributes);
        derivedNames.forEach(name -> names.add(variableName(name)));
        return names;
    }

    /**
     * Checks a formula: it must be at most {@code maxLength} long and work out to a number against a sheet on which
     * every name it reads is 10, reading only {@code names} (or, with none, only what it reads with a fallback, as a
     * PC/NPC without a sheet lacks them all). {@code what} names the formula in the message.
     *
     * @throws IllegalArgumentException with what is wrong
     */
    static void check(String what, String formula, Set<String> names, int maxLength) {
        if (formula.length() > maxLength) {
            throw new IllegalArgumentException("%s can be at most %d characters".formatted(what, maxLength));
        }
        SampleSheet sheet = new SampleSheet();
        String result;
        try {
            result = DiceExpression.evaluate(formula, new Dice(_ -> 1), sheet);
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
        public @NonNull Optional<Object> get(String variable) {
            super.get(variable);
            return Optional.of(10.0);
        }
    }

    /** A sheet's stats and attributes, and then its derived values, worked out when first read. */
    private static final class WithDerived extends VariableContext {

        private final VariableContext sheet;
        private final Supplier<Derived> derived;

        WithDerived(VariableContext sheet, Supplier<Derived> derived) {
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
            return value.isPresent() ? value : derived.get().read(variable);
        }
    }

    /** The most dice one formula may roll, as what is written in the dice log may (see {@link DiceNotation}). */
    static final int MAX_DICE = 100;

    /**
     * The dice an expression rolls, kept as written together ({@code 2d20kl1}, {@code ndl(1, 2, 20)}), in order; at
     * most {@link #MAX_DICE} of them.
     */
    static final class Dice implements DiceRecord {

        private final IntUnaryOperator random;
        private int count;
        private final List<DiceNotation.RolledTerm> rolled = new ArrayList<>();

        Dice(IntUnaryOperator random) {
            this.random = random;
        }

        @Override
        public int applyAsInt(int sides) {
            return random.applyAsInt(sides);
        }

        @Override
        public void rolled(DiceTerm.Rolled dice) {
            count += Math.max(1, dice.term().count()); // a function may roll none, or fewer
            if (count > MAX_DICE) {
                throw new IllegalArgumentException("Roll at most %d dice at once".formatted(MAX_DICE));
            }
            rolled.add(DiceNotation.RolledTerm.of(1, dice));
        }

        /** What the dice came to together: the dice that count, without what the rest of the formula added. */
        int sum() {
            return rolled.stream().mapToInt(DiceNotation.RolledTerm::value).sum();
        }

        /**
         * The dice as the dice log shows a roll: those written together each as one term, in the order rolled, the
         * dice dropped among them struck out, then what the rest of the formula added to make the {@code total}; just
         * the total when no dice were rolled.
         */
        DiceNotation.@NonNull RolledPart shownPart(int total) {
            List<DiceNotation.RolledTerm> terms = new ArrayList<>(rolled);
            int rest = total - sum();
            if (rest != 0 || terms.isEmpty()) {
                terms.add(new DiceNotation.RolledTerm(rest < 0 ? -1 : 1, 0, 0, List.of(), rest));
            }
            return new DiceNotation.RolledPart(null, terms, total);
        }

        /** {@link #shownPart} as a roll of its own. */
        DiceNotation.@NonNull RolledRoll shown(int total) {
            return new DiceNotation.RolledRoll(List.of(shownPart(total)), total);
        }
    }
}
