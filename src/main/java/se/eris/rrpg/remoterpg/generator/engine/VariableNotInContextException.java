package se.eris.rrpg.remoterpg.generator.engine;

import lombok.Getter;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

/**
 * An expression, or a range table, reads a variable that is not set. A form waits for it, and a weight condition does
 * not apply; to a game master it is an error that says which variable is missing, and in which table.
 */
@Getter
public class VariableNotInContextException extends IllegalArgumentException {

    private final String variable;
    /** The table that reads the variable; null when it is not read by a table, or it is not known yet which. */
    private final @Nullable String table;

    public VariableNotInContextException(String variable) {
        super("The variable %s is not set".formatted(variable));
        this.variable = variable;
        this.table = null;
    }

    private VariableNotInContextException(String variable, @NonNull String table, Throwable cause) {
        super("The table %s needs the variable %s".formatted(table, variable), cause);
        this.variable = variable;
        this.table = table;
    }

    /** This, as missing in the table; when a table is named already (one the table rolls), that one stays. */
    public @NonNull VariableNotInContextException in(String table) {
        return this.table != null ? this : new VariableNotInContextException(variable, table, this);
    }
}
