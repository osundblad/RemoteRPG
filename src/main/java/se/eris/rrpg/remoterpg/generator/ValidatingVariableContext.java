package se.eris.rrpg.remoterpg.generator;

import java.util.HashSet;
import java.util.Optional;
import java.util.Set;

public class ValidatingVariableContext extends VariableContext {

    public static ValidatingVariableContext newInstance() {
        return new ValidatingVariableContext();
    }

    Set<String> put = HashSet.newHashSet(128);
    Set<String> get = HashSet.newHashSet(128);

    @Override
    public void put(String variable, Object value) {
        put.add(variable);
    }

    @Override
    public Optional<Object> get(String variable) {
        get.add(variable);
        return Optional.of(0);
    }

    public Set<String> missingVariables() {
        Set<String> unusedVariables = new HashSet<>(get);
        unusedVariables.removeAll(put);
        return unusedVariables;
    }

}
