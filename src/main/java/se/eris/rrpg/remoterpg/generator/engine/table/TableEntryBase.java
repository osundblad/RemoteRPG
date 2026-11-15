package se.eris.rrpg.remoterpg.generator.engine.table;

import lombok.Getter;
import se.eris.rrpg.remoterpg.generator.engine.Attributes;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatableString;
import se.eris.rrpg.remoterpg.generator.engine.Expressions;
import se.eris.rrpg.remoterpg.generator.engine.Limits;
import se.eris.rrpg.remoterpg.generator.engine.Parameter;

import java.util.Set;
import java.util.UUID;

public class TableEntryBase {
    /** The parameters set when this entry is rolled. */
    @Getter
    protected final Set<Parameter> parameters;
    @Getter
    protected final Attributes attributes;
    @Getter
    protected final Expressions expressions;
    @Getter
    protected final Limits limits;
    private final String id;
    private final EvaluatableString result;

    public TableEntryBase(String id, EvaluatableString result, Set<Parameter> parameters, Attributes attributes, Expressions expressions, Limits limits) {
        this.id = id == null ? UUID.randomUUID().toString() : id;
        this.result = result;
        this.parameters = Set.copyOf(parameters);
        this.attributes = attributes;
        this.expressions = expressions;
        this.limits = limits;
    }

    public String id() {
        return id;
    }

    public EvaluatableString result() {
        return result;
    }

    public String asString() {
        return result.asString();
    }

}
