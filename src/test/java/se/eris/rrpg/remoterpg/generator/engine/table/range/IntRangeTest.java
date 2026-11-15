package se.eris.rrpg.remoterpg.generator.engine.table.range;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class IntRangeTest {

    @Test
    void equals_unmatched() {
        assertEquals(IntRange.MATCH_ALL, IntRange.parse("*"));
        assertEquals(IntRange.MATCH_ALL, IntRange.parse("*-*"));
        // ignore whitespace
        assertEquals(IntRange.MATCH_ALL, IntRange.parse("   *\t\n\r "));
        assertEquals(IntRange.MATCH_ALL, IntRange.parse(" * - * "));
    }
}