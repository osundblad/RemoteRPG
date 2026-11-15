package se.eris.rrpg.remoterpg.generator.engine.table;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.generator.engine.table.range.IntRange;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class RangeTableTest {

    @Test
    void add() {
        RangeTable.Entry<String> entry = new RangeTable.Entry<>(IntRange.range(1, 5), "1-5");

        RangeTable<String> table = new RangeTable<>("name");

        // When
        table.add(entry);
        assertThrows(IllegalArgumentException.class, () -> table.add(entry));

        // Then: validate that none were added
        for (int i = 1; i <= 5; i++) {
            assertEquals("1-5", table.get(i));
        }
    }

    @Test
    void add_unmatched() {
        RangeTable.Entry<String> entry = new RangeTable.Entry<>(IntRange.UNMATCHED, "*-*");

        RangeTable<String> table = new RangeTable<>("name");

        // When
        table.add(entry);
        assertThrows(IllegalArgumentException.class, () -> table.add(entry));
    }

    @Test
    void addAll() {
        RangeTable.Entry<String> e1 = new RangeTable.Entry<>(IntRange.range(1, 5), "1-5");
        RangeTable.Entry<String> e2 = new RangeTable.Entry<>(IntRange.from(6), "6+");
        List<RangeTable.Entry<String>> entries = List.of(e1, e2);

        RangeTable<String> table = new RangeTable<>("name");

        // When
        table.addAll(entries);

        // Then
        assertEquals("1-5", table.get(5));
        assertEquals("6+", table.get(Integer.MAX_VALUE));
    }

    @Test
    void addAll_overlapping() {
        RangeTable.Entry<String> e1 = new RangeTable.Entry<>(IntRange.range(1, 5), "1-5");
        RangeTable.Entry<String> e2 = new RangeTable.Entry<>(IntRange.single(5), "6-7");
        List<RangeTable.Entry<String>> entries = List.of(e1, e2);

        RangeTable<String> table = new RangeTable<>("name");

        // When
        assertThrows(IllegalArgumentException.class, () -> table.addAll(entries));

        // Then: validate that none were added
        assertThrows(IllegalArgumentException.class, () -> table.get(1));
        assertThrows(IllegalArgumentException.class, () -> table.get(5));
    }

    @Test
    void get() {
        RangeTable.Entry<String> e1 = new RangeTable.Entry<>(IntRange.range(1, 5), "1-5");
        RangeTable.Entry<String> e2 = new RangeTable.Entry<>(IntRange.range(6, 10), "6-10");
        List<RangeTable.Entry<String>> entries = List.of(e1, e2);

        RangeTable<String> table = new RangeTable<String>("name").addAll(entries);
        assertEquals("1-5", table.get(3));
        assertEquals("6-10", table.get(8));
        assertThrows(IllegalArgumentException.class, () -> table.get(0));
        assertThrows(IllegalArgumentException.class, () -> table.get(11));
    }

    @Test
    void get_unmatched() {
        RangeTable.Entry<String> e1 = new RangeTable.Entry<>(IntRange.range(1, 5), "1-5");
        RangeTable.Entry<String> e2 = new RangeTable.Entry<>(IntRange.range(6, 10), "6-10");
        RangeTable.Entry<String> unmatched = new RangeTable.Entry<>(IntRange.UNMATCHED, "unmatched");
        List<RangeTable.Entry<String>> entries = List.of(e1, e2, unmatched);

        RangeTable<String> table = new RangeTable<String>("name").addAll(entries);
        assertEquals("1-5", table.get(3));
        assertEquals("6-10", table.get(8));
        assertEquals("unmatched", table.get(0));
        assertEquals("unmatched", table.get(11));
    }

}