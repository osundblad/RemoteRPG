package se.eris.rrpg.remoterpg.generator;

import java.util.HashMap;
import java.util.Map;
import java.util.Optional;

public class VariableContext {
    Map<String, Object> variables = HashMap.newHashMap(100);

    public static VariableContext newInstance() {
        return new VariableContext();
    }

    public void put(String variable, Object value) {
        if (variable != null) {
            variables.put(variable, value);
        }
    }

    public Optional<Object> get(String variable) {
        return Optional.ofNullable(variables.get(variable));
    }
}
