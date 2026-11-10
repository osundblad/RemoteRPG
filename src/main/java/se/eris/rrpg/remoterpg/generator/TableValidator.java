package se.eris.rrpg.remoterpg.generator;

import se.eris.rrpg.remoterpg.generator.engine.EvaluatableString;
import se.eris.rrpg.remoterpg.generator.engine.WeightMods;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Checks a table before it is saved. Errors stop the save (a bad name, a negative weight, a stray bracket, an unknown
 * weight modifier); warnings do not, as they may be fixed later (a {@code [name]} no table answers to yet, a table
 * without rows).
 */
public final class TableValidator {

    private static final Pattern EXPRESSION_REF = Pattern.compile("\\$\\{(\\d+)}");

    public record Result(List<String> errors, List<String> warnings) {
    }

    private final Set<String> projectTables;
    private final List<String> errors = new ArrayList<>();
    private final List<String> warnings = new ArrayList<>();
    private final Deque<Set<String>> scopes = new ArrayDeque<>();

    private TableValidator(Set<String> projectTables) {
        this.projectTables = projectTables;
    }

    /** @param projectTables the names of the project's tables, which {@code [name]} may also refer to */
    public static Result validate(TableJson table, Set<String> projectTables) {
        TableValidator validator = new TableValidator(projectTables);
        validator.check(table, table.name() == null ? "" : table.name());
        return new Result(List.copyOf(validator.errors), List.copyOf(validator.warnings));
    }

    private void check(TableJson table, String path) {
        if (!EvaluatableString.isTableName(table.name())) {
            errors.add("%s: a table name may only have letters, digits and _ (underscore will show as space)".formatted(describe(path)));
        }
        Set<String> subNames = new HashSet<>();
        for (TableJson sub : table.subTables()) {
            if (sub.name() != null && !subNames.add(sub.name())) {
                errors.add("%s: two sub-tables are called %s".formatted(describe(path), sub.name()));
            }
        }
        if (table.entries().isEmpty()) {
            warnings.add("%s has no rows".formatted(describe(path)));
        }
        table.attributes().values().forEach(values -> values.forEach(v -> checkRefs(v, 0, describe(path))));
        scopes.push(subNames);
        for (int i = 0; i < table.entries().size(); i++) {
            checkEntry(table.entries().get(i), "%s, row %d".formatted(describe(path), i + 1));
        }
        for (TableJson sub : table.subTables()) {
            check(sub, path + " > " + sub.name());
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
        if (!EvaluatableString.isValid(entry.result())) {
            errors.add("%s: brackets must hold a table name (letters, digits, _)".formatted(where));
        } else if (entry.result() != null) {
            for (String ref : new EvaluatableString(entry.result()).getEvaluations()) {
                if (!resolves(ref)) {
                    warnings.add("%s: no table called %s".formatted(where, ref));
                }
            }
        }
        if (entry.weightMods() != null) {
            for (Map.Entry<String, String> mod : entry.weightMods().entrySet()) {
                try {
                    WeightMods.from(Map.of(mod.getKey(), mod.getValue() == null ? "" : mod.getValue()));
                } catch (RuntimeException e) {
                    errors.add("%s: weight modifier %s: %s is not =N, *N, *N/M, /N, +N, -N or X"
                            .formatted(where, mod.getKey(), mod.getValue()));
                }
            }
        }
        int expressionCount = entry.expressions() == null ? 0 : entry.expressions().size();
        if (entry.expressions() != null && entry.expressions().stream().anyMatch(e -> e == null || e.isBlank())) {
            errors.add("%s: an expression is empty".formatted(where));
        }
        checkRefs(entry.result(), expressionCount, where);
        if (entry.attributes() != null) {
            entry.attributes().values().forEach(values -> values.forEach(v -> checkRefs(v, expressionCount, where)));
        }
    }

    private void checkRefs(String text, int expressionCount, String where) {
        if (text == null) {
            return;
        }
        Matcher matcher = EXPRESSION_REF.matcher(text);
        while (matcher.find()) {
            int n = Integer.parseInt(matcher.group(1));
            if (n < 1 || n > expressionCount) {
                warnings.add("%s: there is no expression %d for ${%d}".formatted(where, n, n));
            }
        }
    }

    private boolean resolves(String ref) {
        return projectTables.contains(ref) || scopes.stream().anyMatch(scope -> scope.contains(ref));
    }

    private static String describe(String path) {
        return path.isEmpty() ? "The table" : path;
    }
}
