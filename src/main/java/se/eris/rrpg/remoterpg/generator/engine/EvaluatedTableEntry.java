package se.eris.rrpg.remoterpg.generator.engine;

import se.eris.rrpg.remoterpg.generator.engine.table.weight.WeightTableEntry;

import java.util.List;

public class EvaluatedTableEntry {
    public static final String FAILURE = "**failures**";
    private final EvaluatableString result;
    private final Attributes attributes;

    public static EvaluatedTableEntry from(WeightTableEntry entry, List<EvaluatedExpression> expressions) {
        EvaluatableString evaluatableString = entry.getEvaluatableString()
                .applyExpressions(expressions);
        Attributes attributes = entry.getAttributes()
                .applyExpressions(expressions);

        return new EvaluatedTableEntry(evaluatableString, attributes);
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

    public String asString() {
        return result.asString();
    }
}
