package se.eris.rrpg.remoterpg.generator.engine.table;

import se.eris.rrpg.remoterpg.generator.VariableContext;
import se.eris.rrpg.remoterpg.generator.engine.Attributes;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatedTableEntry;
import se.eris.rrpg.remoterpg.generator.engine.Expression;
import se.eris.rrpg.remoterpg.generator.engine.RollContext;
import se.eris.rrpg.remoterpg.generator.engine.Parameter;
import se.eris.rrpg.remoterpg.generator.engine.Parameters;
import se.eris.rrpg.remoterpg.generator.engine.table.range.RangeTableEntry;

import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.Set;

public final class RangeTable extends Table {

    private final List<RangeTableEntry> entries = new ArrayList<>();
    private RangeTableEntry fallback;
    /** Gives the value to look up, e.g. {@code $value}; without it the {@code value:N} parameter is used. */
    private final Expression value;
    /** The variable the row reads the looked-up value from. */
    public static final String VALUE = "value";

    public static RangeTable from(String name, List<RangeTableEntry> entries, Collection<Table> subTables, Set<Parameter> parameters, Attributes attributes) {
        return from(name, null, entries, subTables, parameters, attributes);
    }

    /** @param value the expression giving the value to look up, or null to use the {@code value:N} parameter */
    public static RangeTable from(String name, String value, List<RangeTableEntry> entries, Collection<Table> subTables, Set<Parameter> parameters, Attributes attributes) {
        return new RangeTable(name, value == null || value.isBlank() ? null : Expression.from(value.strip()), entries,
                subTables, parameters, attributes);
    }

    /**
     * Used only for validation, must not call addAll.
     */
    private RangeTable() {
        super("used only to validate ranges", Set.of(), Set.of(), Attributes.empty());
        this.value = null;
    }

    private RangeTable(String name, Expression value, List<RangeTableEntry> entries, Collection<Table> subTables, Set<Parameter> parameters, Attributes attributes) {
        super(name, subTables, parameters, attributes);
        this.value = value;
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
    }

    private void validateNoOverlap(RangeTableEntry entry) {
        if (entry.isFallback()) {
            if (this.fallback != null) {
                throw new IllegalArgumentException("Fallback entry already set to %s".formatted(this.fallback));
            }
            this.fallback = entry;
            return;
        }
        Optional<RangeTableEntry> overlap = this.entries.stream()
                .filter(e -> e.overlap(entry))
                .findFirst();
        if (overlap.isPresent()) {
            throw new IllegalArgumentException("Entry %s overlaps with existing entry %s".formatted(entry, overlap.get()));
        }
    }

    public RangeTableEntry get(int value) {
        return entries.stream()
                .filter(entry -> entry.contains(value))
                .findFirst()
                .orElseGet(() -> {
                    if (fallback != null) {
                        return fallback;
                    }
                    throw new IllegalArgumentException("No entry found for value: " + value);
                });
    }

    /** The value to look up: the table's value expression, or else the {@code value:N} parameter. */
    private int value(RollContext context) {
        String text = value != null
                ? context.random().evalExpression(value, context.variables())
                : context.parameters().find("value").orElseThrow(() -> new IllegalArgumentException(
                "Table %s needs the parameter value, for example value:7".formatted(getName())));
        double number;
        try {
            number = Double.parseDouble(text.strip());
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException("Table %s: the value %s is not a number".formatted(getName(), text));
        }
        if (number != Math.rint(number)) {
            throw new IllegalArgumentException("Table %s: the value %s is not a whole number (floor or round it)"
                    .formatted(getName(), text));
        }
        return (int) number;
    }

    @Override
    /**
     * The row whose range holds the value; its result and expressions read the looked-up value as {@code $value}
     * (whether it came from the value expression or the parameter), in a scope of their own.
     */
    public EvaluatedTableEntry roll(RollContext context) {
        Parameters parameters = context.parameters();
        parameters.addAll(getParameters());
        int value = value(context);
        TableEntryBase entry = get(value);
        parameters.addAll(entry.getParameters());
        context.usedLimits().addUse(entry);
        VariableContext row = context.variables().child();
        row.put(VALUE, (double) value);
        return entry.getExpressions().evaluate(entry, context.random(), row).withAttributesFirst(getAttributes());
    }
}
