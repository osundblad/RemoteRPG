package se.eris.rrpg.remoterpg.generator.engine;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.util.Collection;
import java.util.Collections;
import java.util.HashSet;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Stream;

/**
 * Note {@link Parameters} is mutable: the entries rolled during a roll add theirs, which changes the weights of the
 * entries rolled after them.
 */
public class Parameters {

    /** So few names that it does not matter whether their hashes are the same. */
    public static final int FEW = 16;

    private final Set<Parameter> parameters;

    public static @NonNull Parameters empty() {
        return new Parameters(Set.of());
    }

    public static Parameters from(String... parameters) {
        return from(Stream.of(parameters).toList());
    }

    public static @NonNull Parameters from(Collection<String> parameters) {
        return new Parameters(parse(parameters));
    }

    public static @NonNull Parameters of(Parameter... parameters) {
        return new Parameters(Set.of(parameters));
    }

    /** The parameters by name, trimmed, leaving out empty names (and nulls, which a roll request may send). */
    public static @NonNull Set<Parameter> parse(@Nullable Collection<String> parameters) {
        if (parameters == null || parameters.isEmpty()) {
            return Set.of();
        }
        return copyOf(parameters.stream()
                .filter(Objects::nonNull)
                .map(String::trim)
                .filter(p -> !p.isBlank())
                .map(Parameter::of)
                .toList());
    }

    /**
     * The parameters as a set that does not change. Only a few are one of {@link Set#copyOf}, which takes the least
     * memory (every row of a table has a set, most of them empty) but long for many whose hashes are the same: whoever
     * makes a table chooses their names.
     */
    public static @NonNull Set<Parameter> copyOf(Collection<Parameter> parameters) {
        if (parameters.size() <= FEW) {
            return Set.copyOf(parameters);
        }
        return Collections.unmodifiableSet(new HashSet<>(parameters));
    }

    private Parameters(Set<Parameter> parameters) {
        this.parameters = new HashSet<>(parameters);
    }

    public boolean contains(Parameter parameter) {
        return parameters.contains(parameter);
    }

    public void addAll(Collection<Parameter> added) {
        parameters.addAll(added);
    }

    @Override
    public @NonNull String toString() {
        return "Parameters{" + parameters + '}';
    }
}
