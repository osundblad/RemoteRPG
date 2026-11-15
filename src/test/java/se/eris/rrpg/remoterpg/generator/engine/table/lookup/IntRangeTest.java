package se.eris.rrpg.remoterpg.generator.engine.table.lookup;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class IntRangeTest {

    @Test
    void equals_unmatched() {
        assertEquals(IntRange.UNMATCHED, IntRange.parse("*"));
        assertEquals(IntRange.UNMATCHED, IntRange.parse("*-*"));
        // ignore whitespace
        assertEquals(IntRange.UNMATCHED, IntRange.parse("   *\t\n\r "));
        assertEquals(IntRange.UNMATCHED, IntRange.parse(" * - * "));
    }
}