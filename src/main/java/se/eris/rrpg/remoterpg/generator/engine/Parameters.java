package se.eris.rrpg.remoterpg.generator.engine;

import java.util.Collection;
import java.util.HashSet;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * Note {@link Parameters} is mutable: the entries rolled during a roll add theirs, which changes the weights of the
 * entries rolled after them.
 */
public class Parameters {

    private final Set<Parameter> parameters;

    public static Parameters empty() {
        return new Parameters(Set.of());
    }

    public static Parameters from(String... parameters) {
        return from(Stream.of(parameters).toList());
    }

    public static Parameters from(Collection<String> parameters) {
        return new Parameters(parse(parameters));
    }

    public static Parameters of(Parameter... parameters) {
        return new Parameters(Set.of(parameters));
    }

    /** The parameters by name, trimmed, leaving out empty names. */
    public static Set<Parameter> parse(Collection<String> parameters) {
        if (parameters == null || parameters.isEmpty()) {
            return Set.of();
        }
        return parameters.stream()
                .map(String::trim)
                .filter(p -> !p.isBlank())
                .map(Parameter::of)
                .collect(Collectors.toUnmodifiableSet());
    }

    private Parameters(Set<Parameter> parameters) {
        this.parameters = new HashSet<>(parameters);
    }

    public boolean contains(Parameter parameter) {
        return parameters.contains(parameter);
    }

    public Optional<String> find(String parameter) {
        String prefix = parameter + ":";
        return parameters.stream()
                .map(Parameter::parameter)
                .filter(p -> p.startsWith(prefix))
                .map(p -> p.substring(prefix.length()))
                .findFirst();
    }

    public void addAll(Collection<Parameter> added) {
        parameters.addAll(added);
    }

    @Override
    public String toString() {
        return "Parameters{" + parameters + '}';
    }
}
