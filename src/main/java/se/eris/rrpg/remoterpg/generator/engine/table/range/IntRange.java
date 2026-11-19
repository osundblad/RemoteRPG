package se.eris.rrpg.remoterpg.generator.engine.table.range;

import java.util.Objects;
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
}
