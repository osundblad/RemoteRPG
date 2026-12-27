package se.eris.rrpg.remoterpg.generator.engine;

import org.jspecify.annotations.NonNull;

public record Parameter(String parameter) implements Comparable<Parameter> {

    public static @NonNull Parameter of(String parameter) {
        return new Parameter(parameter);
    }

    /** By name: so that a hash set or map finds one among many whose hashes are the same without trying each. */
    @Override
    public int compareTo(Parameter other) {
        return parameter.compareTo(other.parameter);
    }
}
