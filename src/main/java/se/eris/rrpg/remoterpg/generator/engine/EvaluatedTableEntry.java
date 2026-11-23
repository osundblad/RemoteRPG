package se.eris.rrpg.remoterpg.generator.engine;

import se.eris.rrpg.remoterpg.generator.VariableContext;
import se.eris.rrpg.remoterpg.generator.engine.table.TableEntryBase;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;
import java.util.function.UnaryOperator;

public class EvaluatedTableEntry {
    public static final String FAILURE = "**failures**";
    private final EvaluatableString result;
    private final Attributes attributes;
    /** The forms to fill in and how many times, worked out when they are asked for. */
    private final Supplier<Map<String, String>> forms;

    /** The entry with its expression values and inline expressions filled in, see {@link ResultTemplate}. */
    public static EvaluatedTableEntry from(TableEntryBase entry, List<String> values, Evaluator evaluator,
                                           VariableContext variables) {
        UnaryOperator<String> fill = text -> ResultTemplate.apply(text, values, evaluator, variables);
        EvaluatableString result = entry.result().fill(values, evaluator, variables);
        Attributes attributes = entry.getAttributes().mapValues(fill);
        return new EvaluatedTableEntry(result, attributes, () -> {
            Map<String, String> counts = new LinkedHashMap<>();
            entry.getForms().forEach((form, count) ->
                    counts.put(form, ResultTemplate.evaluate(count, values, evaluator, variables)));
            return counts;
        });
    }

    public static EvaluatedTableEntry noPossibleResult(String name) {
        return new EvaluatedTableEntry(new EvaluatableString(""),
                Attributes.from(FAILURE, "No possible result from table [%s]".formatted(name)), Map::of);
    }

    private EvaluatedTableEntry(EvaluatableString result, Attributes attributes, Supplier<Map<String, String>> forms) {
        this.result = result;
        this.attributes = attributes;
        this.forms = forms;
    }

    /** This entry with {@code first} merged in ahead of its own attributes. */
    public EvaluatedTableEntry withAttributesFirst(Attributes first) {
        return first.isEmpty() ? this : new EvaluatedTableEntry(result, first.merge(attributes), forms);
    }

    /**
     * The forms the entry says to fill in: by name, how many times, worked out now (with the entry's values and the
     * roll's variables), in the order they are written.
     */
    public Map<String, String> forms() {
        return forms.get();
    }

    public List<String> getEvaluations() {
        return result.getEvaluations();
    }

    /**
     * The entry's result with the rolls' results in it, and their attributes and its own; fails before the result would
     * grow too long (see {@link RollBudget}).
     */
    public RollResult applyEvaluations(List<RollResult> evaluations, RollBudget budget, String tableName) {
        return result.apply(evaluations, budget, tableName).merge(attributes);
    }

    /**
     * What the entry's own attribute values make: their characters, and one for each value (see
     * {@link RollBudget.Output}).
     */
    public long attributeSize() {
        return attributes.attributes().values().stream()
                .flatMap(List::stream)
                .mapToLong(value -> value.length() + 1L)
                .sum();
    }

}
