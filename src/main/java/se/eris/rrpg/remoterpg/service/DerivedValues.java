package se.eris.rrpg.remoterpg.service;

import se.eris.rrpg.remoterpg.domain.CampaignStat;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.DerivedValue;
import se.eris.rrpg.remoterpg.domain.GearEffects;
import se.eris.rrpg.remoterpg.domain.SheetField;
import se.eris.rrpg.remoterpg.domain.SheetGear;
import se.eris.rrpg.remoterpg.dto.CharacterSheetDto;
import se.eris.rrpg.remoterpg.generator.ValidatingVariableContext;
import se.eris.rrpg.remoterpg.generator.VariableContext;
import se.eris.rrpg.remoterpg.generator.FormFiller;
import se.eris.rrpg.remoterpg.generator.engine.DiceExpression;
import se.eris.rrpg.remoterpg.generator.engine.Evaluator;
import se.eris.rrpg.remoterpg.generator.engine.Parameters;
import se.eris.rrpg.remoterpg.generator.engine.RollBudget;
import se.eris.rrpg.remoterpg.generator.engine.RollContext;
import se.eris.rrpg.remoterpg.generator.engine.RollResult;
import se.eris.rrpg.remoterpg.generator.engine.table.Table;
import se.eris.rrpg.remoterpg.generator.engine.table.TableEvaluation;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.IntUnaryOperator;
import java.util.function.Supplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Works out the campaign's {@link DerivedValue}s for a sheet. A formula reads each stat by its abbreviation
 * ({@code $STY}) as the sheet shows it now: the value, its temporary modifier and the changes of the gear that is on.
 * A formula cannot roll dice: a sheet shows the same value every time it is sent. It can roll the tables of the
 * campaign's tables project as forms do, {@code $[skadebonus value=$STY+$STO]}, as long as they roll no dice either
 * (a range table, or a table of a single row).
 */
public final class DerivedValues {

    public static final int MAX_VALUES = 20;
    public static final int MAX_NAME = 40;

    private static final IntUnaryOperator NO_DICE = _ -> {
        throw new IllegalArgumentException("A derived value cannot roll dice");
    };

    /** Works out the expressions in the tables' rows, without dice. */
    private static final Evaluator NO_DICE_EVALUATOR = new Evaluator() {
        @Override
        public int random(int range) {
            return NO_DICE.applyAsInt(range);
        }

        @Override
        public String evalExpression(String expression, VariableContext variables) {
            return DiceExpression.evaluate(expression, NO_DICE, variables);
        }

        /** A row's {@code ${...}} rolls its tables too, e.g. a sub-table's modifier: {@code ${7 + $[rasjustering]}}. */
        @Override
        public String evalExpression(String expression, VariableContext variables, DiceExpression.TableRoller tables) {
            return DiceExpression.evaluate(expression, NO_DICE, variables, tables);
        }
    };

    private static final Pattern TABLE_TAG = Pattern.compile("\\$\\[([^\\]]*)]");

    /** {@code {name}} not preceded by {@code $}, so the generator's <code>${…}</code> is left alone. */
    private static final Pattern REFERENCE = Pattern.compile("(?<!\\$)\\{([^{}\\r\\n]+)}");

    /** For checking derived values whose tables are not known (an imported campaign): every table name is fine. */
    public static final Set<String> ANY_TABLE = new java.util.AbstractSet<>() {
        @Override
        public boolean contains(Object o) {
            return true;
        }

        @Override
        public java.util.Iterator<String> iterator() {
            return java.util.Collections.emptyIterator();
        }

        @Override
        public int size() {
            return 0;
        }
    };

    private DerivedValues() {
    }

    /** Without tables: a formula that rolls one gets an error. */
    public static List<CharacterSheetDto.Value> of(List<DerivedValue> derived, List<CampaignStat> stats,
                                                   List<SheetField> fields, CharacterSheet sheet) {
        return of(derived, stats, fields, sheet, () -> {
            throw new IllegalArgumentException("The campaign has no tables project");
        });
    }

    /**
     * Each derived value of the sheet, in the campaign's order, with the problem instead of a value when it fails.
     *
     * @param tables the tables {@code $[...]} rolls on, asked for when a formula rolls one; throws
     *               {@link IllegalArgumentException} when there are none
     */
    public static List<CharacterSheetDto.Value> of(List<DerivedValue> derived, List<CampaignStat> stats,
                                                   List<SheetField> fields, CharacterSheet sheet,
                                                   Supplier<List<Table>> tables) {
        return of(derived, stats, fields, sheet, tables, new RollBudget.Output());
    }

    /**
     * {@link #of(List, List, List, CharacterSheet, Supplier)} with every roll the sheet's values make sharing {@code output}
     * (another time limit or clock, for tests).
     */
    static List<CharacterSheetDto.Value> of(List<DerivedValue> derived, List<CampaignStat> stats,
                                            List<SheetField> fields, CharacterSheet sheet,
                                            Supplier<List<Table>> tables, RollBudget.Output output) {
        if (derived.isEmpty()) {
            return List.of();
        }
        VariableContext variables = variables(stats, fields, sheet);
        DiceExpression.TableRoller roller = roller(memoized(tables), output);
        List<CharacterSheetDto.Value> values = new ArrayList<>(derived.size());
        for (DerivedValue d : derived) {
            try {
                // each formula in a scope of its own, so an assignment in one is not seen by the next
                values.add(new CharacterSheetDto.Value(d.name(), d.section(),
                        DiceExpression.evaluate(d.formula(), NO_DICE, variables.child(), roller), null));
            } catch (IllegalArgumentException | IllegalStateException e) {
                values.add(new CharacterSheetDto.Value(d.name(), d.section(), null, e.getMessage()));
            }
        }
        return values;
    }

    /** Whether the text has a {@code {name}} reference that {@link #fillIn} would look up. */
    public static boolean hasReference(String text) {
        return text != null && REFERENCE.matcher(text).find();
    }

    /**
     * The text as a sheet shows it: each {@code {name}} of one of the sheet's derived values, e.g. "1T8+2{skadebonus}",
     * is replaced by its current value ("1T8+2+T4"; nothing for an empty value). Names match trimmed and ignoring
     * case. A name with no value, or whose value could not be worked out, is left as written. The frontend's
     * {@code fillDerived} does the same for the sheet it shows.
     */
    public static String fillIn(String text, List<CharacterSheetDto.Value> values) {
        if (text == null || values.isEmpty() || text.indexOf('{') < 0) {
            return text;
        }
        Map<String, String> byName = new HashMap<>();
        for (CharacterSheetDto.Value v : values) {
            if (v.value() != null) {
                byName.putIfAbsent(v.name().strip().toLowerCase(Locale.ROOT), v.value());
            }
        }
        return REFERENCE.matcher(text).replaceAll(match -> Matcher.quoteReplacement(
                byName.getOrDefault(match.group(1).strip().toLowerCase(Locale.ROOT), match.group())));
    }

    /**
     * Rolls {@code $[...]} as forms do: the tag's parameters and {@code name=expression} variables, then the part.
     * Every roll the sheet's values make shares {@code output}, and its time limit is checked before each variable.
     */
    private static DiceExpression.TableRoller roller(Supplier<List<Table>> tables, RollBudget.Output output) {
        return new DiceExpression.TableRoller() {
            @Override
            public String roll(String tag, VariableContext variables) {
                FormFiller.TagParts parts = FormFiller.readTag(tag);
                List<Table> models = tables.get();
                RollResult result = FormFiller.roll(parts.table(), parts.parameters(), variables,
                        (roll, scope) -> TableEvaluation.fromTables(
                                RollContext.of(NO_DICE_EVALUATOR, Parameters.from(roll.parameters()), scope, output),
                                models)
                                .roll(roll.table()),
                        (expression, scope) -> {
                            output.checkTime(parts.table());
                            return DiceExpression.evaluate(expression, NO_DICE, scope, this);
                        });
                return parts.of(result);
            }
        };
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

    /**
     * The sheet's stats by abbreviation as it shows them now, and the values of its attributes ({@code fields}) by key,
     * as numbers for those that hold numbers, else as text; stats and attributes it has no value for are not set.
     */
    static VariableContext variables(List<CampaignStat> stats, List<SheetField> fields, CharacterSheet sheet) {
        Map<UUID, Integer> gear = new HashMap<>();
        for (SheetGear g : sheet.getGear()) {
            if (g.active()) {
                for (GearEffects.StatChange change : g.effects().stats()) {
                    gear.merge(change.statId(), change.change(), Integer::sum);
                }
            }
        }
        Map<UUID, String> abbreviations = new HashMap<>();
        stats.forEach(s -> abbreviations.put(s.getId(), s.getAbbreviation()));
        VariableContext variables = VariableContext.newInstance();
        Set<String> numbers = new HashSet<>();
        fields.stream().filter(SheetField::holdsNumbers).forEach(f -> numbers.add(f.key()));
        // a number as one, or $INT + $syn would join them as text
        sheet.getData().fields().forEach((key, value) -> variables.put(key,
                numbers.contains(key) && SheetField.isNumber(value) ? (Object) Double.parseDouble(value) : value));
        for (CharacterSheet.StatValue v : sheet.getStats()) {
            String abbreviation = abbreviations.get(v.getStatId());
            if (abbreviation != null) {
                variables.put(abbreviation, (double) (v.getValue() + v.getModifier() + gear.getOrDefault(v.getStatId(), 0)));
            }
        }
        return variables;
    }

    /**
     * Checks the campaign's derived values against its stats' abbreviations.
     *
     * @throws IllegalArgumentException with what is wrong
     */
    public static void validate(List<DerivedValue> derived, Set<String> abbreviations) {
        validate(derived, abbreviations, null);
    }

    /**
     * Checks the campaign's derived values against the names their formulas may read (its stats' abbreviations and its
     * attributes' keys) and the names of the tables they may roll on (null: no tables project).
     *
     * @throws IllegalArgumentException with what is wrong
     */
    public static void validate(List<DerivedValue> derived, Set<String> abbreviations, Set<String> tableNames) {
        if (derived.size() > MAX_VALUES) {
            throw new IllegalArgumentException("A campaign can have at most " + MAX_VALUES + " derived values");
        }
        Set<String> names = new HashSet<>();
        for (DerivedValue d : derived) {
            if (d == null || d.name() == null || d.name().isBlank()) {
                throw new IllegalArgumentException("Every derived value needs a name");
            }
            String name = d.name().strip();
            if (name.length() > MAX_NAME) {
                throw new IllegalArgumentException("Derived value names can be at most " + MAX_NAME + " characters");
            }
            if (!names.add(name.toLowerCase(Locale.ROOT))) {
                throw new IllegalArgumentException("There are two derived values called " + name);
            }
            if (d.section() == null || !DerivedValue.SECTIONS.contains(d.section())) {
                throw new IllegalArgumentException("%s: the section is one of %s, not %s"
                        .formatted(name, String.join(", ", DerivedValue.SECTIONS), d.section()));
            }
            if (d.formula() == null || d.formula().isBlank()) {
                throw new IllegalArgumentException(name + " needs a formula");
            }
            checkTables(name, d.formula(), tableNames);
            ValidatingVariableContext context = new SampleStats();
            try {
                DiceExpression.evaluate(d.formula().strip(), NO_DICE, context, DerivedValues::sampleRoll);
            } catch (IllegalArgumentException e) {
                if (!e.getMessage().startsWith("A derived value cannot roll dice")) {
                    throw new IllegalArgumentException("%s: %s".formatted(name, e.getMessage()));
                }
                throw new IllegalArgumentException(name + ": a derived value cannot roll dice");
            }
            for (String variable : context.missingVariables()) {
                if (!abbreviations.contains(variable)) {
                    throw new IllegalArgumentException("%s: there is no stat %s".formatted(name, variable));
                }
            }
            // read with a fallback ($ras ?? ''): it need not be set, but a name no sheet has is still a mistake
            for (String variable : context.optionalVariables()) {
                if (!abbreviations.contains(variable)) {
                    throw new IllegalArgumentException("%s: there is no stat or attribute %s".formatted(name, variable));
                }
            }
        }
    }

    /** While checking: the tag's {@code name=expression} parameters are read (so their stats are checked), then 1. */
    private static String sampleRoll(String tag, VariableContext variables) {
        for (String parameter : FormFiller.readTag(tag).parameters()) {
            FormFiller.assignment(parameter).ifPresent(assignment ->
                    DiceExpression.evaluate(assignment.expression(), NO_DICE, variables, DerivedValues::sampleRoll));
        }
        return "1";
    }

    /** Every {@code $[...]} of the formula is a roll on a table of the project. */
    private static void checkTables(String name, String formula, Set<String> tableNames) {
        Matcher tag = TABLE_TAG.matcher(formula);
        while (tag.find()) {
            FormFiller.TagParts parts;
            try {
                parts = FormFiller.readTag(tag.group(1));
            } catch (IllegalArgumentException e) {
                throw new IllegalArgumentException("%s: %s".formatted(name, e.getMessage()));
            }
            if (tableNames == null) {
                throw new IllegalArgumentException("%s: rolls on %s, but the campaign has no tables project"
                        .formatted(name, parts.table()));
            }
            if (!tableNames.contains(parts.table())) {
                throw new IllegalArgumentException("%s: the tables project has no table %s"
                        .formatted(name, parts.table()));
            }
        }
    }

    /** Every stat reads 10 while checking a formula (0 would make {@code 1 / $STO} look wrong), and is noted. */
    private static final class SampleStats extends ValidatingVariableContext {

        @Override
        public java.util.Optional<Object> get(String variable) {
            super.get(variable);
            return java.util.Optional.of(10.0);
        }
    }

    /** The values as stored: names and formulas trimmed. */
    public static List<DerivedValue> cleaned(List<DerivedValue> derived) {
        return derived.stream()
                .map(d -> new DerivedValue(d.name().strip(), d.section(), d.formula().strip()))
                .toList();
    }
}
