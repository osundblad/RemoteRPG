package se.eris.rrpg.remoterpg.generator.engine.table;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.generator.engine.Attributes;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatableString;
import se.eris.rrpg.remoterpg.generator.engine.Parameter;
import se.eris.rrpg.remoterpg.generator.engine.table.range.IntRange;
import se.eris.rrpg.remoterpg.generator.engine.table.range.RangeTableEntry;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;

class RangeTableTest {

    @Test
    void aRowTwiceOverlapsItself() {
        RangeTableEntry entry = RangeTableEntry.from(IntRange.range(1, 5), new EvaluatableString("1-5"));

        assertThatThrownBy(() -> RangeTable.from("name", List.of(entry, entry)))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("Entry %s overlaps with existing entry %s".formatted(entry, entry));
    }

    @Test
    void aSecondFallbackIsAnError() {
        RangeTableEntry entry = RangeTableEntry.from(IntRange.MATCH_ALL, new EvaluatableString("*-*"));

        assertThatThrownBy(() -> RangeTable.from("name", List.of(entry, entry)))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("Fallback entry already set to %s".formatted(entry));
    }

    @Test
    void rowsThatTouchDoNotOverlap() {
        RangeTableEntry e1 = RangeTableEntry.from(IntRange.range(1, 5), new EvaluatableString("1-5"));
        RangeTableEntry e2 = RangeTableEntry.from(IntRange.from(6), new EvaluatableString("6+"));

        RangeTable table = RangeTable.from("name", List.of(e1, e2));

        assertSame(e1, table.get(5));
        assertSame(e2, table.get(Integer.MAX_VALUE));
    }

    @Test
    void overlappingRowsAreAnError_withAFallbackBetween() {
        RangeTableEntry e1 = RangeTableEntry.from(IntRange.range(1, 5), new EvaluatableString("1-5"));
        RangeTableEntry fallback = RangeTableEntry.from(IntRange.MATCH_ALL, new EvaluatableString("rest"));
        RangeTableEntry e2 = RangeTableEntry.from(IntRange.single(5), new EvaluatableString("6-7"));

        assertThatThrownBy(() -> RangeTable.from("name", List.of(e1, fallback, e2)))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("Entry %s overlaps with existing entry %s".formatted(e2, e1));
    }

    /** Of the rows a new one overlaps, the error names the one starting last before the new one ends. */
    @Test
    void aRowOverlappingSeveralNamesTheLastOfThem() {
        RangeTableEntry low = RangeTableEntry.from(IntRange.range(1, 2), new EvaluatableString("low"));
        RangeTableEntry high = RangeTableEntry.from(IntRange.range(5, 6), new EvaluatableString("high"));
        RangeTableEntry wide = RangeTableEntry.from(IntRange.range(1, 10), new EvaluatableString("wide"));

        assertThatThrownBy(() -> RangeTable.from("name", List.of(low, high, wide)))
                .hasMessage("Entry %s overlaps with existing entry %s".formatted(wide, high));
    }

    @Test
    void get() {
        RangeTableEntry e1 = RangeTableEntry.from(IntRange.range(1, 5), new EvaluatableString("1-5"));
        RangeTableEntry e2 = RangeTableEntry.from(IntRange.range(6, 10), new EvaluatableString("6-10"));
        List<RangeTableEntry> entries = List.of(e1, e2);

        RangeTable table = RangeTable.from("name", null, entries, Set.of(), Set.of(), Attributes.empty());
        assertSame(e1, table.get(3));
        assertSame(e2, table.get(8));
        assertThrows(IllegalArgumentException.class, () -> table.get(0));
        assertThrows(IllegalArgumentException.class, () -> table.get(11));
    }

    @Test
    void get_unmatched() {
        RangeTableEntry e1 = RangeTableEntry.from(IntRange.range(1, 5), new EvaluatableString("1-5"));
        RangeTableEntry e2 = RangeTableEntry.from(IntRange.range(6, 10), new EvaluatableString("6-10"));
        RangeTableEntry unmatched = RangeTableEntry.from(IntRange.MATCH_ALL, new EvaluatableString("unmatched"));
        List<RangeTableEntry> entries = List.of(e1, e2, unmatched);

        RangeTable table = RangeTable.from("name", null, entries, Set.of(), Set.of(), Attributes.empty());
        assertSame(e1, table.get(3));
        assertSame(e2, table.get(8));
        assertSame(unmatched, table.get(0));
        assertSame(unmatched, table.get(11));
    }

    /** Parsed tables are shared between rolls on several threads, so nothing of them changes after they are made. */
    @Test
    void aTableKeepsItsOwnParametersAndSubTables_andNeitherChanges() {
        RangeTableEntry row = RangeTableEntry.from(IntRange.range(1, 5), new EvaluatableString("1-5"));
        RangeTable sub = RangeTable.from("sub", List.of(row));
        Set<Parameter> parameters = new HashSet<>(Set.of(Parameter.of("a=1")));
        List<Table> subTables = new ArrayList<>(List.of(sub));

        RangeTable table = RangeTable.from("name", null, List.of(row), subTables, parameters, Attributes.empty());
        parameters.add(Parameter.of("b=2"));
        subTables.add(RangeTable.from("other", List.of(row)));

        assertThat(table.getParameters()).containsExactly(Parameter.of("a=1"));
        assertThat(table.getSubTables()).containsOnlyKeys("sub");
        assertThatThrownBy(() -> table.getParameters().add(Parameter.of("c=3")))
                .isInstanceOf(UnsupportedOperationException.class);
        assertThatThrownBy(() -> table.getSubTables().put("other", sub))
                .isInstanceOf(UnsupportedOperationException.class);
    }

}
