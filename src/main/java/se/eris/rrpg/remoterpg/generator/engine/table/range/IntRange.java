package se.eris.rrpg.remoterpg.generator.engine.table.range;

import org.jspecify.annotations.NonNull;

import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.TreeMap;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The values a range table's row holds, from {@code from} to {@code to}, both included; a null end is open
 * ({@code 5-*} is 5 and up, {@code *-0} is 0 and down).
 */
public record IntRange(Integer from, Integer to) {

    private static final Pattern RANGE_PATTERN = Pattern.compile("^\\s*(-?\\d+|\\*)\\s*-\\s*(-?\\d+|\\*)\\s*$");
    /** Every value ({@code *}): a range table's row for the values no other row holds. */
    public static final IntRange MATCH_ALL = new IntRange(null, null);

    public IntRange {
        if (from != null && to != null && from > to) {
            throw new IllegalArgumentException("Invalid range: from (%s) is greater than to (%s)".formatted(from, to));
        }
    }
    public static @NonNull IntRange parse(String s) {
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
    public static @NonNull IntRange from(int from) {
        return new IntRange(from, null);
    }

    public static @NonNull IntRange to(int to) {
        return new IntRange(null, to);
    }

    public static @NonNull IntRange range(int from, int to) {
        return new IntRange(from, to);
    }

    public static @NonNull IntRange single(int single) {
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
     * Things with ranges that do not overlap each other (a range table's rows, or the ranges themselves), sorted by
     * where their ranges start, so that the one a new range overlaps is found from its one neighbour (the one starting
     * last at or before where the new range ends), and the one holding a value from the one starting last at or before
     * it: checking a table of n rows takes n log n steps rather than n squared, which matters for a table of hundreds
     * of thousands of rows.
     *
     * @param <T> what has a range
     */
    public static final class Disjoint<T> {
        private final TreeMap<Integer, T> byStart = new TreeMap<>();
        private final Function<T, IntRange> rangeOf;

        /** @param rangeOf the range of each thing kept */
        public Disjoint(Function<T, IntRange> rangeOf) {
            this.rangeOf = rangeOf;
        }

        /** The one kept here that the range overlaps, if any; as they do not overlap each other, there is one. */
        public @NonNull Optional<T> overlapping(IntRange range) {
            Integer end = range.to() == null ? Integer.MAX_VALUE : range.to();
            Map.Entry<Integer, T> before = byStart.floorEntry(end);
            return before != null && rangeOf.apply(before.getValue()).overlap(range)
                    ? Optional.of(before.getValue()) : Optional.empty();
        }

        /** The one kept here whose range holds the value, if any. */
        public @NonNull Optional<T> containing(int value) {
            Map.Entry<Integer, T> before = byStart.floorEntry(value);
            return before != null && rangeOf.apply(before.getValue()).contains(value)
                    ? Optional.of(before.getValue()) : Optional.empty();
        }

        /** Keeps a thing whose range {@link #overlapping} said overlaps none here. */
        public void add(T item) {
            IntRange range = rangeOf.apply(item);
            byStart.put(range.from() == null ? Integer.MIN_VALUE : range.from(), item);
        }
    }
}
