package se.eris.rrpg.remoterpg.generator.engine.table;

import lombok.Getter;
import se.eris.rrpg.remoterpg.generator.engine.Attributes;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatableString;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatedTableEntry;
import se.eris.rrpg.remoterpg.generator.engine.Evaluator;
import se.eris.rrpg.remoterpg.generator.engine.Parameter;
import se.eris.rrpg.remoterpg.generator.engine.Parameters;
import se.eris.rrpg.remoterpg.generator.engine.UsedLimits;
import se.eris.rrpg.remoterpg.generator.engine.table.range.IntRange;
import se.eris.rrpg.remoterpg.generator.engine.table.range.RangeTableEntry;

import java.util.Collection;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

public final class RangeTable extends Table {

    private final Map<IntRange, RangeTableEntry> entries = new HashMap<>();
    private RangeTableEntry unmatched;

    public RangeTable(String name) {
        super(name, Set.of(), Attributes.empty()); // todo
    }

    public RangeTable(String name, Collection<RangeTableEntry> entries, Set<Parameter> setParameters, Attributes empty) {
        super(name, setParameters, empty);
        addAll(entries);
    }

    public RangeTable addAll(Collection<RangeTableEntry> entries) {
        // validate that none of the added entries overlap
        RangeTable tmpValidationTable = new RangeTable("name");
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

    public EvaluatableString get(int value) {
        return entries.values().stream()
                .filter(entry -> entry.range().contains(value))
                .findFirst()
                .map(RangeTableEntry::result)
                .orElseGet(() -> {
                    if (unmatched != null) {
                        return unmatched.result();
                    }
                    throw new IllegalArgumentException("No entry found for value: " + value);
                });
    }

    @Override
    public EvaluatedTableEntry roll(Evaluator random, Parameters parameters, UsedLimits usedLimits) {
//        parameters.addAll(setParameters);
//        int value = Integer.parseInt(random.evalExpression(rollExpression));
//        TableEntry entry = lookup.get(value);
//        parameters.addAll(entry.getSetParameters());
//        return entry.getExpressions().evaluate(entry, random).withAttributesFirst(attributes);
        return null; // todo
    }
}
