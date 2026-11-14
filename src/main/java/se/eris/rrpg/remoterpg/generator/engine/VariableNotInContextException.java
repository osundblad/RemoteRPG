package se.eris.rrpg.remoterpg.generator.engine;

import se.eris.rrpg.remoterpg.generator.VariableContext;

public class VariableNotInContextException extends IllegalArgumentException {

    public VariableNotInContextException(String variable, VariableContext context) {
        super("Variable [%s] not found in %s ".formatted(variable, context));
    }

}
