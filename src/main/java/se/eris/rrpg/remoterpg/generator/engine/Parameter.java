package se.eris.rrpg.remoterpg.generator.engine;

import org.jspecify.annotations.NonNull;

public record Parameter(String parameter) {

    public static @NonNull Parameter of(String parameter) {
        return new Parameter(parameter);
    }
}
