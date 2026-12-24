package se.eris.rrpg.remoterpg.generator;

import org.jspecify.annotations.NonNull;

import java.util.HashSet;
import java.util.Optional;
import java.util.Set;

public class ValidatingVariableContext extends VariableContext {

    public static @NonNull ValidatingVariableContext newInstance() {
        return new ValidatingVariableContext();
    }

    private final Set<String> put = HashSet.newHashSet(128);
    private final Set<String> get = HashSet.newHashSet(128);
    /** The variables read with a fallback ({@code $name ?? fallback}), which need not be set. */
    private final Set<String> optional = HashSet.newHashSet(16);

    @Override
    public void put(String variable, Object value) {
        put.add(variable);
    }

    @Override
    public @NonNull Optional<Object> get(String variable) {
        get.add(variable);
        return Optional.of(0);
    }

    /** Not set while checking, so the fallback is checked too; the name is noted as one that need not be set. */
    @Override
    public @NonNull Optional<Object> find(String variable) {
        optional.add(variable);
        return Optional.empty();
    }

    /** The variables read with a fallback and never set here: they may be set where the expression is used. */
    public Set<String> optionalVariables() {
        Set<String> names = new HashSet<>(optional);
        names.removeAll(put);
        return names;
    }

    public Set<String> missingVariables() {
        Set<String> unusedVariables = new HashSet<>(get);
        unusedVariables.removeAll(put);
        return unusedVariables;
    }

}
