package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.CampaignStat;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.DerivedValue;
import se.eris.rrpg.remoterpg.domain.SheetField;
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

import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.IntUnaryOperator;
import java.util.function.Predicate;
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
    /**
     * How long the derived values of all the sheets one command works out may roll on tables, together; such a command
     * holds its campaign's turn. Far less than a form may take ({@link RollBudget#MAX_DURATION}), as a derived value
     * rolls no dice, only tables that give a value from the stats.
     */
    public static final Duration MAX_DURATION = Duration.ofSeconds(2);

    /**
     * The problem of a value not worked out as the time of the command was up: that of every sheet it works out
     * together, so it need not be this sheet, or this value, that took long.
     */
    public static final String NOT_IN_TIME = "Not worked out: the campaign's sheets took too long together";

    private static final String ROLLS_DICE = "A derived value cannot roll dice";

    private static final IntUnaryOperator NO_DICE = _ -> {
        throw new IllegalArgumentException(ROLLS_DICE);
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
    public static final Predicate<String> ANY_TABLE = _ -> true;

    private DerivedValues() {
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
        return of(derived, stats, fields, sheet, tables, budget());
    }

    /**
     * A new budget for derived values, with the time limit {@link #MAX_DURATION}: one for each command, which every
     * sheet it works out shares (see {@link SheetCampaign#derivedBudget}).
     */
    public static RollBudget.@NonNull Output budget() {
        return new RollBudget.Output(MAX_DURATION);
    }

    /**
     * {@link #of(List, List, List, CharacterSheet, Supplier)} with every roll the sheet's values make sharing
     * {@code output}: that of the command, which the other sheets it works out share too (or another time limit or
     * clock, for tests). Once its time is up, each value that rolls a table has the problem {@link #NOT_IN_TIME} in
     * place of a value, and its tables are not asked for.
     */
    static List<CharacterSheetDto.Value> of(List<DerivedValue> derived, List<CampaignStat> stats,
                                            List<SheetField> fields, CharacterSheet sheet,
                                            Supplier<List<Table>> tables, RollBudget.Output output) {
        if (derived.isEmpty()) {
            return List.of();
        }
        VariableContext variables = variables(stats, fields, sheet);
        DiceExpression.TableRoller roller = roller(Suppliers.memoized(tables), output);
        List<CharacterSheetDto.Value> values = new ArrayList<>(derived.size());
        for (DerivedValue d : derived) {
            try {
                // each formula in a scope of its own, so an assignment in one is not seen by the next
                values.add(new CharacterSheetDto.Value(d.name(), d.section(),
                        DiceExpression.evaluate(d.formula(), NO_DICE, variables.child(), roller), null));
            } catch (IllegalArgumentException | IllegalStateException e) {
                boolean late = e instanceof RollBudget.RollTooLargeException && output.timeUp();
                values.add(new CharacterSheetDto.Value(d.name(), d.section(), null,
                        late ? NOT_IN_TIME : e.getMessage()));
            }
        }
        return values;
    }

    /** Whether a formula rolls a table, which may take long: one that rolls none is worked out in no time. */
    static boolean rollTables(List<DerivedValue> derived) {
        return derived.stream().anyMatch(d -> d.formula().contains("$["));
    }

    /** Whether the value was not worked out as the time of the command was up (see {@link #NOT_IN_TIME}). */
    public static boolean notInTime(CharacterSheetDto.Value value) {
        return NOT_IN_TIME.equals(value.error());
    }

    /** Whether it was not worked out as the campaign's tables are too large ({@link TablesTooLargeException}). */
    static boolean tooLarge(CharacterSheetDto.Value value) {
        return value.error() != null && TablesTooLargeException.isProblem(value.error());
    }

    /**
     * Whether the text refers to one of the values not worked out for a reason that says nothing of the value itself,
     * the time or the size of the campaign's tables; see {@link #fillIn}.
     */
    public static boolean refersToNotWorkedOut(@Nullable String text, List<CharacterSheetDto.Value> values) {
        return referredTo(text, values, v -> notInTime(v) || tooLarge(v)).isPresent();
    }

    /** The first of those of the values that the text refers to. */
    static Optional<CharacterSheetDto.Value> referredTo(@Nullable String text, List<CharacterSheetDto.Value> values,
                                                        Predicate<CharacterSheetDto.Value> those) {
        if (text == null || text.indexOf('{') < 0) {
            return Optional.empty();
        }
        Map<String, CharacterSheetDto.Value> byName = new HashMap<>();
        values.stream().filter(those).forEach(v -> byName.putIfAbsent(v.name().strip().toLowerCase(Locale.ROOT), v));
        Matcher reference = REFERENCE.matcher(text);
        while (!byName.isEmpty() && reference.find()) {
            CharacterSheetDto.Value found = byName.get(reference.group(1).strip().toLowerCase(Locale.ROOT));
            if (found != null) {
                return Optional.of(found);
            }
        }
        return Optional.empty();
    }

    /** The longest value that takes the place of its {@code {name}}: as much as dice may be, written out. */
    static final int MAX_FILLED_IN = 200;

    /** Whether the text has a {@code {name}} reference that {@link #fillIn} would look up. */
    public static boolean hasReference(@Nullable String text) {
        return text != null && REFERENCE.matcher(text).find();
    }

    /**
     * The text as a sheet shows it: each {@code {name}} of one of the sheet's derived values, e.g. "1T8+2{skadebonus}",
     * is replaced by its current value ("1T8+2+T4"; nothing for an empty value). Names match trimmed and ignoring
     * case. A name with no value, or whose value could not be worked out or is longer than {@link #MAX_FILLED_IN}, is
     * left as written. The frontend's {@code fillDerived} does the same for the sheet it shows, with longer values too
     * except in the names of skills.
     */
    public static String fillIn(@Nullable String text, List<CharacterSheetDto.Value> values) {
        if (text == null || values.isEmpty() || text.indexOf('{') < 0) {
            return text;
        }
        Map<String, String> byName = new HashMap<>();
        for (CharacterSheetDto.Value v : values) {
            if (v.value() != null && v.value().length() <= MAX_FILLED_IN) {
                byName.putIfAbsent(v.name().strip().toLowerCase(Locale.ROOT), v.value());
            }
        }
        return REFERENCE.matcher(text).replaceAll(match -> Matcher.quoteReplacement(
                byName.getOrDefault(match.group(1).strip().toLowerCase(Locale.ROOT), match.group())));
    }

    /**
     * Rolls {@code $[...]} as forms do: the tag's parameters and {@code name=expression} variables, then the part.
     * Every roll the sheet's values make shares {@code output}, and its time limit is checked before each variable, and
     * before the tables are asked for, which may read a large tables project.
     */
    private static DiceExpression.@NonNull TableRoller roller(Supplier<List<Table>> tables, RollBudget.Output output) {
        return new DiceExpression.TableRoller() {
            @Override
            public String roll(String tag, VariableContext variables) {
                FormFiller.TagParts parts = FormFiller.readTag(tag);
                output.checkTime(parts.table());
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

    /**
     * The sheet's stats by abbreviation as it shows them now, and the values of its attributes ({@code fields}) by key,
     * as numbers for those that hold numbers, else as text; stats and attributes it has no value for are not set.
     */
    static VariableContext variables(List<CampaignStat> stats, List<SheetField> fields, CharacterSheet sheet) {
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
                variables.put(abbreviation,
                        (double) (v.getValue() + v.getModifier() + sheet.gearStatChange(v.getStatId())));
            }
        }
        return variables;
    }

    /**
     * Checks the campaign's derived values against the names their formulas may read (its stats' abbreviations and its
     * attributes' keys) and the tables they may roll on: those {@code isTable} accepts by name (null: no tables
     * project).
     *
     * @throws IllegalArgumentException with what is wrong
     */
    public static void validate(List<DerivedValue> derived, Set<String> abbreviations, Predicate<String> isTable) {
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
            checkTables(name, d.formula(), isTable);
            ValidatingVariableContext context = new SampleStats();
            try {
                DiceExpression.evaluate(d.formula().strip(), NO_DICE, context, DerivedValues::sampleRoll);
            } catch (IllegalArgumentException e) {
                String message = e.getMessage();
                boolean dice = message != null && message.startsWith(ROLLS_DICE);
                throw new IllegalArgumentException(name + ": " + (dice ? "a derived value cannot roll dice" : message),
                        e);
            }
            // What a formula reads must be there, and what it reads with a fallback ($ras ?? '') need not be set, but
            // a name no sheet has is still a mistake.
            Map<String, String> read = new LinkedHashMap<>();
            context.missingVariables().forEach(variable -> read.putIfAbsent(variable, "stat"));
            context.optionalVariables().forEach(variable -> read.putIfAbsent(variable, "stat or attribute"));
            read.forEach((variable, what) -> {
                if (!abbreviations.contains(variable)) {
                    throw new IllegalArgumentException("%s: there is no %s %s".formatted(name, what, variable));
                }
            });
        }
    }

    /**
     * A formula that rolls neither dice nor tables, such as a resource's maximum ({@code $POW}), worked out for a
     * sheet whose {@link #variables} these are, in a scope of its own.
     *
     * @throws IllegalArgumentException when it cannot be worked out (a stat the sheet has no value for, dice)
     */
    static String evaluate(String formula, VariableContext variables) {
        return DiceExpression.evaluate(formula, NO_DICE, variables.child());
    }

    /**
     * A formula that rolls neither dice nor tables worked out as {@link #validate} checks one, with every stat and
     * attribute it reads at 10: checked first by {@link #validate}, so it can be worked out.
     */
    static String sampleValue(String formula) {
        return DiceExpression.evaluate(formula, NO_DICE, new SampleStats());
    }

    /** While checking: the tag's {@code name=expression} parameters are read (so their stats are checked), then 1. */
    private static @NonNull String sampleRoll(String tag, VariableContext variables) {
        for (String parameter : FormFiller.readTag(tag).parameters()) {
            FormFiller.assignment(parameter).ifPresent(assignment ->
                    DiceExpression.evaluate(assignment.expression(), NO_DICE, variables, DerivedValues::sampleRoll));
        }
        return "1";
    }

    /** Every {@code $[...]} of the formula is a roll on a table of the project. */
    private static void checkTables(String name, String formula, Predicate<String> isTable) {
        Matcher tag = TABLE_TAG.matcher(formula);
        while (tag.find()) {
            FormFiller.TagParts parts;
            try {
                parts = FormFiller.readTag(tag.group(1));
            } catch (IllegalArgumentException e) {
                throw new IllegalArgumentException("%s: %s".formatted(name, e.getMessage()));
            }
            if (isTable == null) {
                throw new IllegalArgumentException("%s: rolls on %s, but the campaign has no tables project"
                        .formatted(name, parts.table()));
            }
            if (!isTable.test(parts.table())) {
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
    public static @NonNull List<DerivedValue> cleaned(List<DerivedValue> derived) {
        return derived.stream()
                .map(d -> new DerivedValue(d.name().strip(), d.section(), d.formula().strip()))
                .toList();
    }
}
