package se.eris.rrpg.remoterpg.generator.engine.table;

import se.eris.rrpg.remoterpg.generator.VariableContext;
import se.eris.rrpg.remoterpg.generator.engine.Attributes;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatableString;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatedTableEntry;
import se.eris.rrpg.remoterpg.generator.engine.RollContext;
import se.eris.rrpg.remoterpg.generator.engine.Parameter;
import se.eris.rrpg.remoterpg.generator.engine.Parameters;
import se.eris.rrpg.remoterpg.generator.engine.table.range.IntRange;
import se.eris.rrpg.remoterpg.generator.engine.table.range.RangeTableEntry;

import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.TreeMap;
import java.util.regex.Pattern;

public final class RangeTable extends Table {

    private final List<RangeTableEntry> entries = new ArrayList<>();
    /** The entries' ranges, to find an overlap quickly (see {@link IntRange.Disjoint}). */
    private final IntRange.Disjoint ranges = new IntRange.Disjoint();
    /** The entries by where their range starts: as they do not overlap, a value's entry is the one starting last at or
     * before it, if it reaches the value. */
    private final TreeMap<Integer, RangeTableEntry> byStart = new TreeMap<>();
    private RangeTableEntry fallback;
    /**
     * The name of the variable whose value is looked up, as the table gives it (stripped of a leading {@code $});
     * checked when rolling, so one bad table does not stop the others of its project.
     */
    private final String variable;
    /** The variable a table looks up when it does not name another. */
    public static final String DEFAULT_VARIABLE = "value";
    /** A variable name, as a form assigns it ({@code STO=3d6}). */
    private static final Pattern VARIABLE_NAME = Pattern.compile(EvaluatableString.VARIABLE_NAME);

    /**
     * @param value the name of the variable to look up, with or without a leading {@code $}; null or blank:
     *              {@link #DEFAULT_VARIABLE}
     */
    public static RangeTable from(String name, String value, List<RangeTableEntry> entries, Collection<Table> subTables, Set<Parameter> parameters, Attributes attributes) {
        return new RangeTable(name, variableOf(value), entries, subTables, parameters, attributes);
    }

    /**
     * The variable a table's {@code value} names: the text without a leading {@code $} (as tables used to write it),
     * {@link #DEFAULT_VARIABLE} when blank. It is a variable name only when {@link #isVariableName} says so.
     */
    public static String variableOf(String value) {
        if (value == null || value.isBlank()) {
            return DEFAULT_VARIABLE;
        }
        String text = value.strip();
        return text.startsWith("$") ? text.substring(1) : text;
    }

    /** Whether the text is a variable name: a letter (any language), then letters, digits and _. */
    public static boolean isVariableName(String text) {
        return text != null && VARIABLE_NAME.matcher(text).matches();
    }

    /**
     * Used only for validation, must not call addAll.
     */
    private RangeTable() {
        super("used only to validate ranges", Set.of(), Set.of(), Attributes.empty());
        this.variable = null;
    }

    private RangeTable(String name, String variable, List<RangeTableEntry> entries, Collection<Table> subTables, Set<Parameter> parameters, Attributes attributes) {
        super(name, subTables, parameters, attributes);
        this.variable = variable;
        addAll(entries);
    }

    public static RangeTable from(String name) {
        return from(name, null, List.of(), Set.of(), Set.of(), Attributes.empty());
    }

    public RangeTable addAll(List<RangeTableEntry> entries) {
        // validate that none of the added entries overlap
        RangeTable tmpValidationTable = new RangeTable();
        entries.forEach(tmpValidationTable::add);
        // validate that none of the added entries overlap the existing entries
        entries.forEach(this::validateNoOverlap);
        // add the entries
        entries.forEach(this::addInternal);
        return this;
    }

    public RangeTable add(RangeTableEntry entry) {
        validateNoOverlap(entry);
        addInternal(entry);
        return this;
    }

    private void addInternal(RangeTableEntry entry) {
        if (entry.isFallback()) {
            this.fallback = entry;
            return;
        }
        this.entries.add(entry);
        this.ranges.add(entry.range());
        this.byStart.put(entry.range().from() == null ? Integer.MIN_VALUE : entry.range().from(), entry);
    }

    private void validateNoOverlap(RangeTableEntry entry) {
        if (entry.isFallback()) {
            if (this.fallback != null) {
                throw new IllegalArgumentException("Fallback entry already set to %s".formatted(this.fallback));
            }
            this.fallback = entry;
            return;
        }
        if (ranges.overlaps(entry.range())) {
            Optional<RangeTableEntry> overlap = this.entries.stream()
                    .filter(e -> e.overlap(entry))
                    .findFirst();
            throw new IllegalArgumentException("Entry %s overlaps with existing entry %s"
                    .formatted(entry, overlap.map(Object::toString).orElse("?")));
        }
    }

    /** The entry whose range holds the value, else the fallback entry; found in log n steps (see {@link #byStart}). */
    public RangeTableEntry get(int value) {
        Map.Entry<Integer, RangeTableEntry> candidate = byStart.floorEntry(value);
        if (candidate != null && candidate.getValue().contains(value)) {
            return candidate.getValue();
        }
        if (fallback != null) {
            return fallback;
        }
        throw new IllegalArgumentException("No entry found for value: " + value);
    }

    /**
     * The value to look up: the table's variable, read from the roll's variables. A missing variable is passed on as
     * it is, so a form waits for it.
     */
    private int value(RollContext context) {
        if (!isVariableName(variable)) {
            throw new IllegalArgumentException("Table %s: the value %s is not a variable name (such as value or STO)"
                    .formatted(getName(), variable));
        }
        String text = context.random().evalExpression("$" + variable, context.variables());
        double number;
        try {
            number = Double.parseDouble(text.strip());
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException("Table %s: $%s is %s, not a number".formatted(getName(), variable, text));
        }
        if (number != Math.rint(number)) {
            throw new IllegalArgumentException("Table %s: $%s is %s, not a whole number (floor or round it)"
                    .formatted(getName(), variable, text));
        }
        return (int) number;
    }

    /**
     * The row whose range holds the table's variable; its result and expressions read the variable under its own
     * name, in a scope of their own. No other variable is set for the row, so a table can use {@code $value} for
     * something else when it looks up another variable.
     */
    @Override
    public EvaluatedTableEntry roll(RollContext context) {
        Parameters parameters = context.parameters();
        parameters.addAll(getParameters());
        int value = value(context);
        TableEntryBase entry = get(value);
        parameters.addAll(entry.getParameters());
        context.usedLimits().addUse(entry);
        VariableContext row = context.variables().child();
        return entry.getExpressions().evaluate(entry, context.random(), row).withAttributesFirst(getAttributes());
    }
}
