package se.eris.rrpg.remoterpg.generator.engine.table;

import se.eris.rrpg.remoterpg.generator.engine.Attributes;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatedTableEntry;
import se.eris.rrpg.remoterpg.generator.engine.Evaluator;
import se.eris.rrpg.remoterpg.generator.engine.Parameter;
import se.eris.rrpg.remoterpg.generator.engine.Parameters;
import se.eris.rrpg.remoterpg.generator.engine.UsedLimits;
import se.eris.rrpg.remoterpg.generator.engine.table.range.IntRange;
import se.eris.rrpg.remoterpg.generator.engine.table.range.RangeTableEntry;

import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

public final class RangeTable extends Table {

    private final Map<IntRange, RangeTableEntry> entries = new HashMap<>();
    private RangeTableEntry unmatched;

    public static RangeTable from(String name, List<RangeTableEntry> entries, Collection<Table> subTables, Set<Parameter> parameters, Attributes attributes) {
        return new RangeTable(name, entries, subTables, parameters, attributes);
    }

    /**
     * Used only for validation, must not call addAll.
     */
    private RangeTable() {
        super("used only to validate ranges", Set.of(), Set.of(), Attributes.empty());
    }

    private RangeTable(String name, Collection<RangeTableEntry> entries, Collection<Table> subTables, Set<Parameter> parameters, Attributes attributes) {
        super(name, subTables, parameters, attributes);
        addAll(entries);
    }

    public static RangeTable from(String name) {
        return new RangeTable(name, Set.of(), Set.of(), Set.of(), Attributes.empty());
    }

    public RangeTable addAll(Collection<RangeTableEntry> entries) {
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
        if (entry.range().equals(IntRange.UNMATCHED)) {
            this.unmatched = entry;
            return;
        }
        this.entries.put(entry.range(), entry);
    }

    private void validateNoOverlap(RangeTableEntry entry) {
        if (entry.range().equals(IntRange.UNMATCHED)) {
            if (this.unmatched != null) {
                throw new IllegalArgumentException("Unmatched entry already set to %s".formatted(this.unmatched));
            }
            this.unmatched = entry;
            return;
        }
        Optional<IntRange> overlap = this.entries.keySet().stream()
                .filter(range -> range.overlap(entry.range()))
                .findFirst();
        if (overlap.isPresent()) {
            throw new IllegalArgumentException("Entry %s overlaps with existing entry %s".formatted(entry, overlap.get()));
        }
    }

    public RangeTableEntry get(int value) {
        return entries.values().stream()
                .filter(entry -> entry.range().contains(value))
                .findFirst()
                .orElseGet(() -> {
                    if (unmatched != null) {
                        return unmatched;
                    }
                    throw new IllegalArgumentException("No entry found for value: " + value);
                });
    }

    @Override
    public EvaluatedTableEntry roll(Evaluator random, Parameters parameters, UsedLimits usedLimits) {
        parameters.addAll(getParameters());
        String text = parameters.find("value").orElseThrow(() -> new IllegalArgumentException(
                "Table %s needs the parameter value, for example value:7".formatted(getName())));
        int value;
        try {
            value = Integer.parseInt(text.strip());
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException("Table %s: value:%s is not a whole number".formatted(getName(), text));
        }
        TableEntryBase entry = get(value);
        parameters.addAll(entry.getParameters());
        usedLimits.addUse(entry);
        return entry.getExpressions().evaluate(entry, random).withAttributesFirst(getAttributes());
    }
}
