package se.eris.rrpg.remoterpg.generator.engine.table;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.generator.engine.Attributes;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatableString;
import se.eris.rrpg.remoterpg.generator.engine.table.range.IntRange;
import se.eris.rrpg.remoterpg.generator.engine.table.range.RangeTableEntry;

import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;

class RangeTableTest {

    @Test
    void add() {
        RangeTableEntry entry = RangeTableEntry.from("id", IntRange.range(1, 5), EvaluatableString.from("1-5"));

        RangeTable table = RangeTable.from("name");

        // When
        table.add(entry);
        assertThrows(IllegalArgumentException.class, () -> table.add(entry));

        // Then: validate that none were added
        for (int i = 1; i <= 5; i++) {
            assertEquals("1-5", table.get(i).asString());
        }
    }

    @Test
    void add_unmatched() {
        RangeTableEntry entry = RangeTableEntry.from("id", IntRange.MATCH_ALL, EvaluatableString.from("*-*"));

        RangeTable table = RangeTable.from("name");

        // When
        table.add(entry);
        assertThrows(IllegalArgumentException.class, () -> table.add(entry));
    }

    @Test
    void addAll() {
        RangeTableEntry e1 = RangeTableEntry.from("id", IntRange.range(1, 5), EvaluatableString.from("1-5"));
        RangeTableEntry e2 = RangeTableEntry.from("id", IntRange.from(6), EvaluatableString.from("6+"));
        List<RangeTableEntry> entries = List.of(e1, e2);

        RangeTable table = RangeTable.from("name");

        // When
        table.addAll(entries);

        // Then
        assertEquals("1-5", table.get(5).asString());
        assertEquals("6+", table.get(Integer.MAX_VALUE).asString());
    }

    @Test
    void addAll_overlapping() {
        RangeTableEntry e1 = RangeTableEntry.from("id", IntRange.range(1, 5), EvaluatableString.from("1-5"));
        RangeTableEntry e2 = RangeTableEntry.from("id", IntRange.single(5), EvaluatableString.from("6-7"));
        List<RangeTableEntry> entries = List.of(e1, e2);

        RangeTable table = RangeTable.from("name");

        // When
        assertThrows(IllegalArgumentException.class, () -> table.addAll(entries));

        // Then: validate that none were added
        assertThrows(IllegalArgumentException.class, () -> table.get(1));
        assertThrows(IllegalArgumentException.class, () -> table.get(5));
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

}