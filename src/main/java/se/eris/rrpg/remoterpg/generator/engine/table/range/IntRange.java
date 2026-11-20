package se.eris.rrpg.remoterpg.generator.engine.table.range;

import java.util.Map;
import java.util.Objects;
import java.util.TreeMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public record IntRange(Integer from, Integer to) {

    private static final Pattern RANGE_PATTERN = Pattern.compile("^\\s*(-?\\d+|\\*)\\s*-\\s*(-?\\d+|\\*)\\s*$");
    /**
     *
     */
    public static final IntRange MATCH_ALL = new IntRange(null, null);

    public IntRange {
        if (from != null && to != null && from > to) {
            throw new IllegalArgumentException("Invalid range: from (%s) is greater than to (%s)".formatted(from, to));
        }
    }
    public static IntRange parse(String s) {
        if (Objects.equals(s.replaceAll("\\s", ""), "*")) {
            return MATCH_ALL;
        }
        Matcher matcher = RANGE_PATTERN.matcher(s);
        if (!matcher.matches()) {
            throw new IllegalArgumentException("Invalid range: %s (accepted format: '<int>-<int>')".formatted(s));
        }
        String group1 = matcher.group(1);
        String group2 = matcher.group(2);
        Integer from = group1.equals("*") ? null :Integer.valueOf(group1);
        Integer to = group2.equals("*") ? null :Integer.valueOf(group2);
        return new IntRange(from, to);
    }
    public static IntRange from(int from) {
        return new IntRange(from, null);
    }

    public static IntRange to(int to) {
        return new IntRange(null, to);
    }

    public static IntRange range(int from, int to) {
        return new IntRange(from, to);
    }

    public static IntRange single(int single) {
        return new IntRange(single, single);
    }

    public boolean contains(int value) {
        if (from == null) {
            return to == null || value <= to;
        }
        return value >= from && (to == null || value <= to);
    }

    public boolean overlap(IntRange other) {
        return (((this.to == null) || (other.from == null) || (this.to >= other.from)) &&
                ((this.from == null) || (other.to == null) || (this.from <= other.to)));
    }

    public boolean isMatchAll() {
        return equals(IntRange.MATCH_ALL);
    }

    /**
     * Ranges that do not overlap each other, sorted by where they start, so that whether a new range overlaps any of
     * them is found from its one neighbour (the range starting last at or before where it ends): checking a table of
     * n rows takes n log n steps rather than n squared, which matters for a table of hundreds of thousands of rows.
     */
    public static final class Disjoint {
        private final TreeMap<Integer, IntRange> byStart = new TreeMap<>();

        /** Whether the range overlaps one already here. */
        public boolean overlaps(IntRange range) {
            Integer end = range.to() == null ? Integer.MAX_VALUE : range.to();
            Map.Entry<Integer, IntRange> before = byStart.floorEntry(end);
            return before != null && before.getValue().overlap(range);
        }

        /** Keeps a range that {@link #overlaps} said overlaps none here. */
        public void add(IntRange range) {
            byStart.put(range.from() == null ? Integer.MIN_VALUE : range.from(), range);
        }
    }
}
