package se.eris.rrpg.remoterpg.generator.engine.table.lookup;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class LookupTableTest {

    @Test
    void add() {
        LookupTable.Entry<String> entry = new LookupTable.Entry<>(IntRange.range(1, 5), "1-5");

        LookupTable<String> table = new LookupTable<>();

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
        LookupTable.Entry<String> entry = new LookupTable.Entry<>(IntRange.UNMATCHED, "*-*");

        LookupTable<String> table = new LookupTable<>();

        // When
        table.add(entry);
        assertThrows(IllegalArgumentException.class, () -> table.add(entry));
    }

    @Test
    void addAll() {
        LookupTable.Entry<String> e1 = new LookupTable.Entry<>(IntRange.range(1, 5), "1-5");
        LookupTable.Entry<String> e2 = new LookupTable.Entry<>(IntRange.from(6), "6+");
        List<LookupTable.Entry<String>> entries = List.of(e1, e2);

        LookupTable<String> table = new LookupTable<>();

        // When
        table.addAll(entries);

        // Then
        assertEquals("1-5", table.get(5));
        assertEquals("6+", table.get(Integer.MAX_VALUE));
    }

    @Test
    void addAll_overlapping() {
        LookupTable.Entry<String> e1 = new LookupTable.Entry<>(IntRange.range(1, 5), "1-5");
        LookupTable.Entry<String> e2 = new LookupTable.Entry<>(IntRange.single(5), "6-7");
        List<LookupTable.Entry<String>> entries = List.of(e1, e2);

        LookupTable<String> table = new LookupTable<>();

        // When
        assertThrows(IllegalArgumentException.class, () -> table.addAll(entries));

        // Then: validate that none were added
        assertThrows(IllegalArgumentException.class, () -> table.get(1));
        assertThrows(IllegalArgumentException.class, () -> table.get(5));
    }

    @Test
    void get() {
        LookupTable.Entry<String> e1 = new LookupTable.Entry<>(IntRange.range(1, 5), "1-5");
        LookupTable.Entry<String> e2 = new LookupTable.Entry<>(IntRange.range(6, 10), "6-10");
        List<LookupTable.Entry<String>> entries = List.of(e1, e2);

        LookupTable<String> table = new LookupTable<String>().addAll(entries);
        assertEquals("1-5", table.get(3));
        assertEquals("6-10", table.get(8));
        assertThrows(IllegalArgumentException.class, () -> table.get(0));
        assertThrows(IllegalArgumentException.class, () -> table.get(11));
    }

    @Test
    void get_unmatched() {
        LookupTable.Entry<String> e1 = new LookupTable.Entry<>(IntRange.range(1, 5), "1-5");
        LookupTable.Entry<String> e2 = new LookupTable.Entry<>(IntRange.range(6, 10), "6-10");
        LookupTable.Entry<String> unmatched = new LookupTable.Entry<>(IntRange.UNMATCHED, "unmatched");
        List<LookupTable.Entry<String>> entries = List.of(e1, e2, unmatched);

        LookupTable<String> table = new LookupTable<String>().addAll(entries);
        assertEquals("1-5", table.get(3));
        assertEquals("6-10", table.get(8));
        assertEquals("unmatched", table.get(0));
        assertEquals("unmatched", table.get(11));
    }

}