package se.eris.rrpg.remoterpg.generator.engine;

import se.eris.rrpg.remoterpg.generator.VariableContext;
import se.eris.rrpg.remoterpg.generator.engine.table.TableEntryBase;

import java.util.List;
import java.util.function.UnaryOperator;

public class EvaluatedTableEntry {
    public static final String FAILURE = "**failures**";
    private final EvaluatableString result;
    private final Attributes attributes;

    /** The entry with its expression values and inline expressions filled in, see {@link ResultTemplate}. */
    public static EvaluatedTableEntry from(TableEntryBase entry, List<String> values, Evaluator evaluator,
                                           VariableContext variables) {
        UnaryOperator<String> fill = text -> ResultTemplate.apply(text, values, evaluator, variables);
        EvaluatableString result = new EvaluatableString(fill.apply(entry.result().asString()));
        Attributes attributes = entry.getAttributes().mapValues(fill);
        return new EvaluatedTableEntry(result, attributes);
    }

    public static EvaluatedTableEntry noPossibleResult(String name) {
        return new EvaluatedTableEntry(new EvaluatableString(""),
                Attributes.from(FAILURE, "No possible result from table [%s]".formatted(name)));
    }

    private EvaluatedTableEntry(EvaluatableString result, Attributes attributes) {
        this.result = result;
        this.attributes = attributes;
    }

    /** This entry with {@code first} merged in ahead of its own attributes. */
    public EvaluatedTableEntry withAttributesFirst(Attributes first) {
        return first.isEmpty() ? this : new EvaluatedTableEntry(result, first.merge(attributes));
    }

    public List<String> getEvaluations() {
        return result.getEvaluations();
    }

    public RollResult applyEvaluations(List<RollResult> evaluations) {
        return result.apply(evaluations).merge(attributes);
    }

}
