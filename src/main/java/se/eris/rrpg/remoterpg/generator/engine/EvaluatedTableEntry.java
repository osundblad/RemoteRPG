package se.eris.rrpg.remoterpg.generator.engine;

import org.jspecify.annotations.NonNull;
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

    /**
     * The entry of the table with its expression values and inline expressions filled in, see {@link ResultTemplate}.
     * The result and each attribute value fail before they would grow longer than a result may be, and each attribute
     * value counts against what the request may make as it is made: its characters and one for the value (see
     * {@link RollBudget.Output}).
     */
    public static @NonNull EvaluatedTableEntry from(TableEntryBase entry, List<String> values, Evaluator evaluator,
                                                    VariableContext variables, RollBudget budget, String tableName) {
        UnaryOperator<String> fill = text -> {
            String value = ResultTemplate.apply(text, values, evaluator, variables, budget, tableName);
            budget.made(tableName, value.length() + 1L);
            return value;
        };
        EvaluatableString result = entry.result().fill(values, evaluator, variables, budget, tableName);
        Attributes attributes = entry.getAttributes().mapValues(fill);
        return new EvaluatedTableEntry(result, attributes, () -> {
            Map<String, String> counts = new LinkedHashMap<>();
            entry.getForms().forEach((form, count) ->
                    counts.put(form, ResultTemplate.evaluate(count, values, evaluator, variables)));
            return counts;
        });
    }

    public static @NonNull EvaluatedTableEntry noPossibleResult(String name) {
        return new EvaluatedTableEntry(new EvaluatableString(""),
                Attributes.from(FAILURE, "No possible result from table [%s]".formatted(name)), Map::of);
    }

    private EvaluatedTableEntry(EvaluatableString result, Attributes attributes, Supplier<Map<String, String>> forms) {
        this.result = result;
        this.attributes = attributes;
        this.forms = forms;
    }

    /**
     * This entry with {@code first}, the attributes of the table rolled, merged in ahead of its own; they count against
     * what the request may make, as the entry's own do.
     */
    public @NonNull EvaluatedTableEntry withAttributesFirst(Attributes first, RollBudget budget, String tableName) {
        if (first.isEmpty()) {
            return this;
        }
        budget.made(tableName, size(first));
        return new EvaluatedTableEntry(result, first.merge(attributes), forms);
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

    /** What attribute values make: their characters, and one for each value (see {@link RollBudget.Output}). */
    private static long size(Attributes attributes) {
        return attributes.attributes().values().stream()
                .flatMap(List::stream)
                .mapToLong(value -> value.length() + 1L)
                .sum();
    }

}
