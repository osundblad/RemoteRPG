package se.eris.rrpg.remoterpg.generator.engine;

import java.util.Collection;
import java.util.HashSet;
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
        return new Parameters(parameters.stream()
                .map(String::trim)
                .filter(p -> !p.isEmpty())
                .map(Parameter::of)
                .collect(Collectors.toSet()));
    }

    public static Parameters of(Parameter... parameters) {
        return new Parameters(Set.of(parameters));
    }

    private Parameters(Set<Parameter> parameters) {
        this.parameters = new HashSet<>(parameters);
    }

    public boolean contains(Parameter parameter) {
        return parameters.contains(parameter);
    }

    public void apply(ModParameters modParameters) {
        this.parameters.addAll(modParameters.getAddParameters());
    }

    @Override
    public String toString() {
        return "Parameters{" + parameters + '}';
    }
}
