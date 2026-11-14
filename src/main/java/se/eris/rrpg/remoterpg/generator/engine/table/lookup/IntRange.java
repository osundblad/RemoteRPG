package se.eris.rrpg.remoterpg.generator.engine.table.lookup;

import java.util.Objects;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public record IntRange(Integer from, Integer to) {

    private static final Pattern RANGE_PATTERN = Pattern.compile("^(-?\\d+|\\*) *- *(-?\\d+|\\*)$");
    public static final IntRange UNMATCHED = new IntRange(null, null);

    public IntRange {
        assert from == null || to == null || from <= to;
    }
    public static IntRange parse(String s) {
        if (Objects.equals(s, "*")) {
            return UNMATCHED;
        }
        Matcher matcher = RANGE_PATTERN.matcher(s);
        if (!matcher.matches()) {
            throw new IllegalArgumentException("Invalid range: %s (accepted format: '<int>-<int>')".formatted(s));
        }
        Integer from = matcher.group(1).equals("*") ? null :Integer.valueOf(matcher.group(1));
        Integer to = matcher.group(2).equals("*") ? null :Integer.valueOf(matcher.group(2));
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
}
