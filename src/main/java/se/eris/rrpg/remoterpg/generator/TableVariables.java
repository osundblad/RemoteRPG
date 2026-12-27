package se.eris.rrpg.remoterpg.generator;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatableString;
import se.eris.rrpg.remoterpg.generator.engine.ResultTemplate;
import se.eris.rrpg.remoterpg.generator.engine.WeightMods;
import se.eris.rrpg.remoterpg.generator.engine.table.RangeTable;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.Comparator;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeMap;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The variables a table, and the tables it rolls, read: what a game master may want to give when rolling it. It is a
 * hint, so whatever cannot be read (a null, an unclosed tag, a table there is none of) is passed over. Expressions are
 * looked through rather than worked out, which would stop at the first mistake and need values to go on with.
 */
public final class TableVariables {

    /**
     * A variable read. {@code required}: the rolled table looks it up, so no roll works without it; others are read by
     * some rows only, or done without. {@code text}: it is compared with, or falls back to, a text.
     */
    public record Variable(String name, boolean required, boolean text) {
    }

    /**
     * A quoted text, as expressions write it; possessive, so a long one cannot exhaust the matcher's stack. One that
     * never ends goes on to the end, so that it is not looked for again from each quote after it.
     */
    private static final String QUOTED =
            "'[^'\\\\]*+(?:\\\\.[^'\\\\]*+)*+'?+|\"[^\"\\\\]*+(?:\\\\.[^\"\\\\]*+)*+\"?+";
    /**
     * A quoted text (group {@code before}: one compared with the variable after it), a variable (with {@code after}:
     * compared with, or falling back to, the text after it) or a table roll. A text is taken whole, so a {@code $} in
     * it is nothing.
     */
    private static final Pattern READS = Pattern.compile(
            "(?:(?:" + QUOTED + ")(?<before>\\s*[=!]=\\s*(?=\\$\\p{L}))?)"
                    + "|\\$(?<variable>" + EvaluatableString.VARIABLE_NAME + ")(?<after>\\s*(?:[=!]=|\\?\\?)\\s*(?=['\"]))?"
                    + "|\\$\\[\\s*(?<table>" + EvaluatableString.TABLE_NAME + ")\\s*]",
            Pattern.DOTALL);

    /** A table, and the sub-tables its {@code $[name]} finds: its own, then those of the tables around it. */
    private record Scope(Scope around, TableJson table) {
    }

    /** The sub-tables of each table looked in, by name, the first of each. */
    private final Map<TableJson, Map<String, TableJson>> subTables = new IdentityHashMap<>();

    private final Function<String, TableJson> projectTables;
    /** The project's tables by name, each asked for once (null: there is none), so that each is looked at once. */
    private final Map<String, TableJson> loaded = new HashMap<>();
    private final Set<TableJson> seen = Collections.newSetFromMap(new IdentityHashMap<>());
    private final Deque<Scope> waiting = new ArrayDeque<>();
    /** The variables read, and whether as text. */
    private final Map<String, Boolean> read = new TreeMap<>();
    /** The variables that weight tables' rows set, for the tables rolled after too. */
    private final Set<String> set = new HashSet<>();

    private TableVariables(Function<String, TableJson> projectTables) {
        this.projectTables = projectTables;
    }

    /**
     * The variables that a roll of the project's table reads, the required first, then by name.
     *
     * @param projectTables the project's table of a name, or null when it has none (that can be rolled)
     */
    public static @NonNull List<Variable> of(String table, Function<String, TableJson> projectTables) {
        return new TableVariables(projectTables).variables(table);
    }

    private @NonNull List<Variable> variables(String name) {
        TableJson table = projectTable(name);
        if (table == null) {
            return List.of();
        }
        waiting.add(new Scope(null, table));
        while (!waiting.isEmpty()) {
            Scope scope = waiting.poll();
            if (seen.add(scope.table())) {
                look(scope);
            }
        }
        String lookedUp = lookedUp(table);
        return read.entrySet().stream()
                .filter(e -> e.getKey().equals(lookedUp) || !set.contains(e.getKey()))
                .map(e -> new Variable(e.getKey(), e.getKey().equals(lookedUp), e.getValue()))
                .sorted(Comparator.comparing((Variable v) -> !v.required()).thenComparing(Variable::name))
                .toList();
    }

    private TableJson projectTable(String name) {
        if (!loaded.containsKey(name)) {
            loaded.put(name, projectTables.apply(name));
        }
        return loaded.get(name);
    }

    /** The variable a range table looks up; null for a weight table, or when it names none that can be. */
    private static @Nullable String lookedUp(TableJson table) {
        if (!TableJson.TYPE_RANGE.equals(table.type())) {
            return null;
        }
        String variable = RangeTable.variableOf(table.value());
        return RangeTable.isVariableName(variable) ? variable : null;
    }

    private void look(Scope scope) {
        TableJson table = scope.table();
        String lookedUp = lookedUp(table);
        if (lookedUp != null) {
            reads(lookedUp, false);
        }
        for (EntryJson entry : table.entries()) {
            if (entry != null) {
                look(entry, scope, TableJson.TYPE_RANGE.equals(table.type()));
            }
        }
    }

    /** A row: what it sets itself it does not need; in a range table, where that stays in the row, only the row. */
    private void look(EntryJson entry, Scope scope, boolean ownScope) {
        if (entry.weightMods() != null && !ownScope) {
            entry.weightMods().keySet().stream()
                    .filter(Objects::nonNull)
                    .filter(WeightMods::isCondition)
                    .forEach(key -> look(WeightMods.conditionExpression(key), Set.of(), scope));
        }
        List<String> expressions = new ArrayList<>();
        if (entry.expressions() != null) {
            entry.expressions().stream().filter(Objects::nonNull).forEach(expressions::add);
        }
        if (entry.forms() != null) {
            entry.forms().values().stream().filter(Objects::nonNull).forEach(expressions::add);
        }
        addTemplate(entry.result(), expressions, scope, true);
        if (entry.attributes() != null) {
            entry.attributes().values().stream()
                    .filter(Objects::nonNull)
                    .flatMap(Collection::stream)
                    .forEach(value -> addTemplate(value, expressions, scope, false));
        }
        Set<String> setHere = new HashSet<>();
        for (String expression : expressions) {
            Matcher assignment = EvaluatableString.ASSIGNMENT.matcher(expression);
            if (assignment.lookingAt()) {
                setHere.add(assignment.group(1));
            }
        }
        if (!ownScope) {
            set.addAll(setHere);
        }
        expressions.forEach(expression -> look(expression, setHere, scope));
    }

    /** Adds the text's {@code ${...}} to the expressions, and follows its {@code $[...]}, which only a result rolls. */
    private void addTemplate(@Nullable String text, List<String> expressions, Scope scope, boolean rolls) {
        if (text == null) {
            return;
        }
        List<ResultTemplate.Part> parts;
        try {
            parts = ResultTemplate.parse(text);
        } catch (IllegalArgumentException e) {
            return; // saved before it was checked; rolling it says what is wrong
        }
        for (ResultTemplate.Part part : parts) {
            if (part instanceof ResultTemplate.Inline(String expression)) {
                expressions.add(expression);
            } else if (rolls && part instanceof ResultTemplate.Roll(String rolled)) {
                follow(rolled, scope);
            }
        }
    }

    private void look(String expression, Set<String> setHere, Scope scope) {
        Matcher reads = READS.matcher(expression);
        boolean textBefore = false;
        while (reads.find()) {
            String variable = reads.group("variable");
            if (variable != null && !setHere.contains(variable)) {
                reads(variable, textBefore || reads.group("after") != null);
            }
            textBefore = reads.group("before") != null;
            if (reads.group("table") != null) {
                follow(reads.group("table"), scope);
            }
        }
    }

    private void reads(String variable, boolean text) {
        read.merge(variable, text, Boolean::logicalOr);
    }

    /** The table of that name in the scope, with its own; null when it is one of the project's, if any. */
    private @Nullable Scope find(String name, Scope from) {
        for (Scope scope = from; scope != null; scope = scope.around()) {
            TableJson sub = subTables.computeIfAbsent(scope.table(), TableVariables::byName).get(name);
            if (sub != null) {
                return new Scope(scope, sub);
            }
        }
        return null;
    }

    private static Map<String, TableJson> byName(TableJson table) {
        Map<String, TableJson> byName = new HashMap<>();
        for (TableJson sub : table.subTables()) {
            if (sub != null && sub.name() != null) {
                byName.putIfAbsent(sub.name(), sub);
            }
        }
        return byName;
    }

    /** The table a row rolls is looked at too. */
    private void follow(String name, Scope scope) {
        Scope found = find(name, scope);
        if (found != null) {
            waiting.add(found);
            return;
        }
        TableJson table = projectTable(name);
        if (table != null) {
            waiting.add(new Scope(null, table));
        }
    }
}
