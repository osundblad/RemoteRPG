package se.eris.rrpg.remoterpg.generator.engine;

import org.jspecify.annotations.NonNull;

import java.util.List;

public class Limits {

    private static final Limits LIMITS_EMPTY = new Limits(List.of());
    private final List<Limit> limits;

    public static @NonNull Limits empty() {
        return LIMITS_EMPTY;
    }

    public static Limits from(List<Limit> limits) {
        if (limits.isEmpty()) {
            return Limits.empty();
        }
        return new Limits(List.copyOf(limits));
    }

    private Limits(List<Limit> limits) {
        this.limits = limits;
    }

    public List<Limit> asList() {
        return limits;
    }
}
