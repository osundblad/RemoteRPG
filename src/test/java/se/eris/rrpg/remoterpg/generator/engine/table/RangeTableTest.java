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
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class RangeTableTest {

    @Test
    void aRowTwiceOverlapsItself() {
        RangeTableEntry entry = RangeTableEntry.from("id", IntRange.range(1, 5), EvaluatableString.from("1-5"));

        assertThatThrownBy(() -> RangeTable.from("name", List.of(entry, entry)))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("Entry %s overlaps with existing entry %s".formatted(entry, entry));
    }

    @Test
    void aSecondFallbackIsAnError() {
        RangeTableEntry entry = RangeTableEntry.from("id", IntRange.MATCH_ALL, EvaluatableString.from("*-*"));

        assertThatThrownBy(() -> RangeTable.from("name", List.of(entry, entry)))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("Fallback entry already set to %s".formatted(entry));
    }

    @Test
    void rowsThatTouchDoNotOverlap() {
        RangeTableEntry e1 = RangeTableEntry.from("id", IntRange.range(1, 5), EvaluatableString.from("1-5"));
        RangeTableEntry e2 = RangeTableEntry.from("id", IntRange.from(6), EvaluatableString.from("6+"));

        RangeTable table = RangeTable.from("name", List.of(e1, e2));

        assertEquals("1-5", table.get(5).asString());
        assertEquals("6+", table.get(Integer.MAX_VALUE).asString());
    }

    @Test
    void overlappingRowsAreAnError_withAFallbackBetween() {
        RangeTableEntry e1 = RangeTableEntry.from("id", IntRange.range(1, 5), EvaluatableString.from("1-5"));
        RangeTableEntry fallback = RangeTableEntry.from("id", IntRange.MATCH_ALL, EvaluatableString.from("rest"));
        RangeTableEntry e2 = RangeTableEntry.from("id", IntRange.single(5), EvaluatableString.from("6-7"));

        assertThatThrownBy(() -> RangeTable.from("name", List.of(e1, fallback, e2)))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("Entry %s overlaps with existing entry %s".formatted(e2, e1));
    }

    @Test
    void get() {
        RangeTableEntry e1 = RangeTableEntry.from("id", IntRange.range(1, 5), EvaluatableString.from("1-5"));
        RangeTableEntry e2 = RangeTableEntry.from("id", IntRange.range(6, 10), EvaluatableString.from("6-10"));
        List<RangeTableEntry> entries = List.of(e1, e2);

        RangeTable table = RangeTable.from("name", null, entries, Set.of(), Set.of(), Attributes.empty());
        assertEquals("1-5", table.get(3).asString());
        assertEquals("6-10", table.get(8).asString());
        assertThrows(IllegalArgumentException.class, () -> table.get(0));
        assertThrows(IllegalArgumentException.class, () -> table.get(11));
    }

    @Test
    void get_unmatched() {
        RangeTableEntry e1 = RangeTableEntry.from("id", IntRange.range(1, 5), EvaluatableString.from("1-5"));
        RangeTableEntry e2 = RangeTableEntry.from("id", IntRange.range(6, 10), EvaluatableString.from("6-10"));
        RangeTableEntry unmatched = RangeTableEntry.from("id", IntRange.MATCH_ALL, EvaluatableString.from("unmatched"));
        List<RangeTableEntry> entries = List.of(e1, e2, unmatched);

        RangeTable table = RangeTable.from("name", null, entries, Set.of(), Set.of(), Attributes.empty());
        assertEquals("1-5", table.get(3).asString());
        assertEquals("6-10", table.get(8).asString());
        assertEquals("unmatched", table.get(0).asString());
        assertEquals("unmatched", table.get(11).asString());
    }

    /** Parsed tables are shared between rolls on several threads, so nothing of them changes after they are made. */
    @Test
    void aTableKeepsItsOwnParametersAndSubTables_andNeitherChanges() {
        RangeTableEntry row = RangeTableEntry.from("id", IntRange.range(1, 5), EvaluatableString.from("1-5"));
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
