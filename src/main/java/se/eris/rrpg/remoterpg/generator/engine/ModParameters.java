package se.eris.rrpg.remoterpg.generator.engine;

import java.util.Collection;
import java.util.Set;
import java.util.stream.Collectors;

/** The parameters an entry adds when it is rolled. */
public class ModParameters {

    private final Set<Parameter> addParameters;

    public static ModParameters empty() {
        return new ModParameters(Set.of());
    }

    public static ModParameters from(Collection<String> parameters) {
        if (parameters == null) {
            return empty();
        }
        return new ModParameters(parameters.stream().map(Parameter::of).collect(Collectors.toSet()));
    }

    public ModParameters(Set<Parameter> addParameters) {
        this.addParameters = addParameters;
    }

    public Collection<Parameter> getAddParameters() {
        return addParameters;
    }
}
