package se.eris.rrpg.remoterpg.generator;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.generator.engine.DiceExpression;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatableString;
import se.eris.rrpg.remoterpg.generator.engine.ResultTemplate;
import se.eris.rrpg.remoterpg.generator.engine.WeightMods;
import se.eris.rrpg.remoterpg.generator.engine.table.RangeTable;
import se.eris.rrpg.remoterpg.generator.engine.table.range.IntRange;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.function.Supplier;

/**
 * Checks a table before it is saved. Errors stop the save (a bad name, a negative weight, a bad or overlapping range,
 * a stray bracket, an unknown weight modifier, a null where a row, sub-table, parameter or attribute value belongs);
 * warnings do not, as they may be fixed later (a {@code $[name]} no table answers to yet, a table without rows).
 */
public final class TableValidator {

    public record Result(List<String> errors, List<String> warnings) {
    }

    /** How deep sub-tables may nest: far deeper than any table needs, and each level indents the table as text more. */
    static final int MAX_NESTING = 20;
    /** The most expressions of one table that are worked out to check them. */
    static final int MAX_CHECKED = 50_000;
    /** The most dice those may roll together: each is rolled, and dice that are kept or dropped are sorted too. */
    static final int MAX_DICE_CHECKED = 1_000_000;

    private final Set<String> projectTables;
    private final Set<String> projectForms;
    private final Messages errors = new Messages();
    private final Messages warnings;
    private final Deque<Set<String>> scopes = new ArrayDeque<>();
    /** How many expressions, and dice, may still be worked out; the first is negative once that was said. */
    private int expressionsLeft;
    private int diceLeft = MAX_DICE_CHECKED;

    private TableValidator(Set<String> projectTables, Set<String> projectForms, int expressions) {
        this.expressionsLeft = expressions;
        this.warnings = new Messages(expressions >= 0);
        this.projectTables = projectTables;
        this.projectForms = projectForms;
    }

    /**
     * @param projectTables the names of the project's tables, which {@code $[name]} may also refer to
     * @param projectForms  the names of the project's forms, which rows may have filled in
     */
    public static @NonNull Result validate(TableJson table, Set<String> projectTables, Set<String> projectForms) {
        return validated(table, new TableValidator(projectTables, projectForms, MAX_CHECKED));
    }

    /**
     * Why the table cannot be used, without its warnings: its expressions are not worked out, which only warns, and
     * takes long for many of them. For the many tables of an upload.
     */
    public static @NonNull List<String> errors(TableJson table, Set<String> projectTables, Set<String> projectForms) {
        return validated(table, new TableValidator(projectTables, projectForms, -1)).errors();
    }

    private static @NonNull Result validated(TableJson table, TableValidator validator) {
        validator.check(table, table.name() == null ? "" : table.name());
        return new Result(validator.errors.list(), validator.warnings.list());
    }

    private void check(TableJson table, String path) {
        if (!EvaluatableString.isTableName(table.name())) {
            errors.add("%s: a table name may only have letters, digits and _ (underscore will show as space)".formatted(describe(path)));
        }
        Set<String> subNames = new HashSet<>();
        for (int i = 0; i < table.subTables().size(); i++) {
            TableJson sub = table.subTables().get(i);
            if (sub == null) {
                errors.add("%s: sub-table %d is null".formatted(describe(path), i + 1));
            } else if (sub.name() != null && !subNames.add(sub.name())) {
                errors.add("%s: two sub-tables are called %s".formatted(describe(path), sub.name()));
            }
        }
        if (table.entries().isEmpty()) {
            warnings.add("%s has no rows".formatted(describe(path)));
        }
        checkFallbacks(table, describe(path));
        if (TableJson.TYPE_RANGE.equals(table.type())) {
            checkRanges(table.entries(), describe(path));
            checkValue(table.value(), describe(path));
        } else if (table.value() != null && !table.value().isBlank()) {
            warnings.add("%s: only a range table uses a value".formatted(describe(path)));
        }
        if (!TableJson.TYPE_RANGE.equals(table.type()) && !TableJson.TYPE_WEIGHT.equals(table.type())) {
            errors.add("%s: the type is weight or range, not %s".formatted(describe(path), table.type()));
        }
        checkParameters(table.parameters(), describe(path));
        checkAttributes(table.attributes(), 0, describe(path));
        scopes.push(subNames);
        for (int i = 0; i < table.entries().size(); i++) {
            String where = "%s, row %d".formatted(describe(path), i + 1);
            if (table.entries().get(i) == null) {
                errors.add("%s is null".formatted(where));
            } else {
                checkEntry(table.entries().get(i), where);
            }
        }
        if (scopes.size() > MAX_NESTING && !table.subTables().isEmpty()) {
            errors.add("%s: sub-tables may nest at most %d deep".formatted(describe(path), MAX_NESTING));
            scopes.pop();
            return;
        }
        for (TableJson sub : table.subTables()) {
            if (sub != null) {
                check(sub, Messages.cut(path, 2 * Messages.MAX_NAME) + " > "
                        + Messages.cut(String.valueOf(sub.name()), Messages.MAX_NAME));
            }
        }
        scopes.pop();
    }

    private void checkEntry(EntryJson entry, String where) {
        if (entry.weight() != null && entry.weight() < 0) {
            errors.add("%s: the weight cannot be negative".formatted(where));
        }
        if (entry.limit() != null && entry.limit() < 0) {
            errors.add("%s: the limit cannot be negative".formatted(where));
        }
        if (entry.limits() != null) {
            entry.limits().forEach((key, value) -> {
                if (key.isBlank() || value == null || value < 0) {
                    errors.add("%s: limit %s needs a name and a number of at least 0".formatted(where, key));
                }
            });
        }
        String problem = EvaluatableString.problem(entry.result());
        if (problem != null) {
            errors.add("%s: %s".formatted(where, problem));
        } else if (entry.result() != null) {
            for (String ref : new EvaluatableString(entry.result()).getEvaluations()) {
                if (!resolves(ref)) {
                    warnings.add(() -> "%s: no table called %s".formatted(where, ref));
                }
            }
        }
        if (entry.weightMods() != null) {
            for (Map.Entry<String, String> mod : entry.weightMods().entrySet()) {
                if (WeightMods.isCondition(mod.getKey())) {
                    checkCondition(mod.getKey(), where);
                }
                try {
                    WeightMods.Modifier.from(mod.getValue() == null ? "" : mod.getValue());
                } catch (RuntimeException e) {
                    errors.add("%s: weight modifier %s: %s is not =N, *N, *N/M, /N, +N, -N or X"
                            .formatted(where, mod.getKey(), mod.getValue()));
                }
            }
        }
        int expressionCount = entry.expressions() == null ? 0 : entry.expressions().size();
        if (entry.expressions() != null && entry.expressions().stream().anyMatch(e -> e == null || e.isBlank())) {
            errors.add("%s: an expression is empty".formatted(where));
        } else if (entry.expressions() != null) {
            for (int i = 0; i < entry.expressions().size(); i++) {
                checkExpression(entry.expressions().get(i), "%s: expression %d".formatted(where, i + 1));
            }
        }
        if (problem == null) {
            checkRefs(entry.result(), expressionCount, where);
        }
        checkParameters(entry.parameters(), where);
        checkAttributes(entry.attributes(), expressionCount, where);
        checkForms(entry.forms(), expressionCount, where);
    }

    /** A form filled in has a name and how many times; one the project does not have is only warned about. */
    private void checkForms(@Nullable Map<String, String> forms, int expressionCount, String where) {
        if (forms == null) {
            return;
        }
        forms.forEach((form, count) -> {
            if (form.isBlank() || count == null || count.isBlank()) {
                errors.add("%s: form %s needs a name and how many of it".formatted(where, form));
                return;
            }
            if (!warnings.kept()) {
                return; // what follows only warns
            }
            if (!projectForms.contains(form)) {
                warnings.add("%s: no form called %s".formatted(where, form));
            }
            String of = "%s: the number of the form %s".formatted(where, Messages.cut(form, Messages.MAX_NAME));
            for (int n : refs(() -> ResultTemplate.refsOf(count))) {
                if (n < 1 || n > expressionCount) {
                    warnings.add(() -> "%s: there is no expression %d for $%d".formatted(of, n, n));
                }
            }
            checkExpression(count, of);
        });
    }

    /** A parameter may be blank (it is left out) but not null, which reading it into a roll cannot take. */
    private void checkParameters(@Nullable List<String> parameters, String where) {
        if (parameters == null) {
            return;
        }
        for (int i = 0; i < parameters.size(); i++) {
            if (parameters.get(i) == null) {
                errors.add("%s: parameter %d is null".formatted(where, i + 1));
            }
        }
    }

    /** Each attribute is a list of values, none of them null; the values may use the row's expressions. */
    private void checkAttributes(@Nullable Map<String, List<String>> attributes, int expressionCount, String where) {
        if (attributes == null) {
            return;
        }
        attributes.forEach((name, values) -> {
            if (values == null) {
                errors.add("%s: attribute %s is null".formatted(where, name));
                return;
            }
            String shortName = Messages.cut(name, Messages.MAX_NAME);
            for (int i = 0; i < values.size(); i++) {
                if (values.get(i) == null) {
                    int number = i + 1;
                    errors.add(() -> "%s: attribute %s, value %d is null".formatted(where, shortName, number));
                } else {
                    checkRefs(values.get(i), expressionCount, where);
                }
            }
        });
    }

    /** Every row has a range such as 1-4, 5-*, *-0 or * (the rest), and no two rows share a value. */
    private void checkRanges(List<EntryJson> entries, String path) {
        IntRange.Disjoint<IntRange> ranges = new IntRange.Disjoint<>(Function.identity());
        boolean rest = false;
        for (int i = 0; i < entries.size(); i++) {
            String where = "%s, row %d".formatted(path, i + 1);
            if (entries.get(i) == null) {
                continue; // said where the rows are checked
            }
            String text = entries.get(i).range();
            IntRange range;
            try {
                range = IntRange.parse(text == null ? "" : text);
            } catch (IllegalArgumentException e) {
                errors.add("%s: the range %s is not like 1-4, 5-*, *-0 or *"
                        .formatted(where, text == null || text.isBlank() ? "(none)" : text));
                continue;
            }
            if (range.equals(IntRange.MATCH_ALL)) {
                if (rest) {
                    errors.add("%s: only one row can have the range *".formatted(where));
                }
                rest = true;
            } else if (ranges.overlapping(range).isPresent()) {
                errors.add("%s: the range %s overlaps another row".formatted(where, text.strip()));
            } else {
                ranges.add(range);
            }
        }
    }

    /**
     * A weight table has at most one fallback row, which is never drawn, so its weight, weight mods and limits do
     * nothing; a range table has none (its {@code *} row is the rest).
     */
    private void checkFallbacks(TableJson table, String where) {
        List<Integer> fallbacks = new ArrayList<>();
        for (int i = 0; i < table.entries().size(); i++) {
            EntryJson entry = table.entries().get(i);
            if (entry != null && entry.fallsBack()) {
                fallbacks.add(i + 1);
                if (entry.weight() != null || (entry.weightMods() != null && !entry.weightMods().isEmpty())
                        || entry.limit() != null || (entry.limits() != null && !entry.limits().isEmpty())) {
                    warnings.add("%s, row %d: a fallback row is never drawn, so its weight, weight mods and limits do nothing"
                            .formatted(where, i + 1));
                }
            }
        }
        if (fallbacks.isEmpty()) {
            return;
        }
        if (TableJson.TYPE_RANGE.equals(table.type())) {
            errors.add("%s: a range table has no fallback row; a row with the range * takes the rest".formatted(where));
        } else if (fallbacks.size() > 1) {
            errors.add("%s: rows %s are fallback rows; a table has at most one".formatted(where,
                    String.join(", ", fallbacks.stream().map(String::valueOf).toList())));
        }
    }

    /** A weight mod's condition {@code ${expression}} reads the roll's variables, which are not known here: it is only read, not worked out. */
    private void checkCondition(String key, String where) {
        String expression = WeightMods.conditionExpression(key);
        if (expression.isEmpty()) {
            errors.add("%s: the weight condition %s is empty".formatted(where, key));
            return;
        }
        try {
            DiceExpression.check(expression);
        } catch (RuntimeException e) {
            errors.add("%s: the weight condition %s: %s".formatted(where, key, e.getMessage()));
        }
    }

    /** A range table's value names the variable it looks up (blank: value); $name is read as name. */
    private void checkValue(String value, String where) {
        if (!RangeTable.isVariableName(RangeTable.variableOf(value))) {
            errors.add("%s: the value %s is not a variable name (such as value or STO); work out a sum where the table is rolled, e.g. $[table value=$STO+$STY]"
                    .formatted(where, value.strip()));
        }
    }

    private void checkRefs(@Nullable String text, int expressionCount, String where) {
        if (text == null) {
            return;
        }
        List<ResultTemplate.Part> parts;
        try {
            parts = ResultTemplate.parse(text);
        } catch (IllegalArgumentException e) {
            errors.add("%s: %s".formatted(where, e.getMessage()));
            return;
        }
        if (!warnings.kept()) {
            return; // what follows only warns
        }
        for (int n : refs(() -> ResultTemplate.refs(text))) {
            if (n < 1 || n > expressionCount) {
                warnings.add(() -> "%s: there is no expression %d for $%d".formatted(where, n, n));
            }
        }
        for (ResultTemplate.Part part : parts) {
            if (part instanceof ResultTemplate.Inline(String expression)) {
                checkExpression(expression, "%s: ${%s}".formatted(where, expression));
            }
        }
    }

    /**
     * The expression numbers {@code refs} finds; none when an expression's {@code $n} is too large a number, which
     * checking that expression warns of.
     */
    private static List<Integer> refs(Supplier<List<Integer>> refs) {
        try {
            return refs.get();
        } catch (IllegalArgumentException e) {
            return List.of();
        }
    }

    /**
     * Warns when an expression cannot be worked out, so a mistake (such as "d(6") shows when the table is saved rather
     * than when it is rolled. The roll's variables are not known here, so every variable reads as 0, and a table it
     * rolls ({@code $[name]}, a table name only) as 1, warned of when no table answers to it.
     */
    private void checkExpression(String expression, String where) {
        if (expressionsLeft < 0) {
            return;
        }
        if (expressionsLeft == 0 || diceLeft <= 0) {
            warnings.add("%s: not checked, nor what follows: the table has too many expressions or dice".formatted(where));
            expressionsLeft = -1;
            return;
        }
        expressionsLeft--;
        try {
            DiceExpression.evaluate(ResultTemplate.replaceRefs(expression, _ -> "1"), _ -> {
                        diceLeft--;
                        return 1;
                    },
                    ValidatingVariableContext.newInstance(), (tag, _) -> {
                        if (!resolves(EvaluatableString.requireTableName(tag))) {
                            warnings.add("%s: no table called %s".formatted(where, tag));
                        }
                        return "1";
                    });
        } catch (RuntimeException e) {
            warnings.add("%s: %s".formatted(where, e.getMessage()));
        }
    }

    private boolean resolves(String ref) {
        return projectTables.contains(ref) || scopes.stream().anyMatch(scope -> scope.contains(ref));
    }

    private static String describe(String path) {
        return path.isEmpty() ? "The table" : Messages.cut(path, 2 * Messages.MAX_NAME);
    }
}
