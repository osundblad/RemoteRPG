package se.eris.rrpg.remoterpg.generator;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;

/**
 * Named values for expressions ({@code $name}). Names are case sensitive. A {@link #child() child} reads its parent's
 * variables, but what is put in it stays in the child: a table rolled from a form sees the form's variables without
 * changing them.
 */
public class VariableContext {
    private final Map<String, Object> variables = HashMap.newHashMap(100);
    private final VariableContext parent;

    public static @NonNull VariableContext newInstance() {
        return new VariableContext(null);
    }

    protected VariableContext() {
        this(null);
    }

    private VariableContext(VariableContext parent) {
        this.parent = parent;
    }

    /** A scope of its own that reads this context's variables too. */
    public @NonNull VariableContext child() {
        return new VariableContext(this);
    }

    public void put(@Nullable String variable, Object value) {
        if (variable != null) {
            variables.put(variable, value);
        }
    }

    /**
     * The variable when it is set, as {@link #get}, for a read that has a fallback ({@code $name ?? fallback}): one that
     * needs no value, which checking contexts tell from a read that does.
     */
    public Optional<Object> find(String variable) {
        Object value = variables.get(variable);
        if (value != null) {
            return Optional.of(value);
        }
        return parent == null ? Optional.empty() : parent.find(variable);
    }

    public Optional<Object> get(String variable) {
        Object value = variables.get(variable);
        if (value != null) {
            return Optional.of(value);
        }
        return parent == null ? Optional.empty() : parent.get(variable);
    }

    /** This scope's own variables by name, without its parent's; what is set later is not in it. */
    public @NonNull Map<String, Object> own() {
        return Collections.unmodifiableMap(new HashMap<>(variables));
    }

    @Override
    public @NonNull String toString() {
        return parent == null ? variables.keySet().toString() : variables.keySet() + " < " + parent;
    }
}
