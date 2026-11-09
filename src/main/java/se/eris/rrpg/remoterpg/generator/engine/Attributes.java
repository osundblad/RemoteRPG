package se.eris.rrpg.remoterpg.generator.engine;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;

/** Named lists of values collected along the tables a roll passes through. */
public record Attributes(Map<String, List<String>> attributes) {

    private static final Attributes EMPTY = new Attributes(Map.of());

    public Attributes {
        Map<String, List<String>> copy = new LinkedHashMap<>();
        attributes.forEach((key, value) -> copy.put(key, List.copyOf(value)));
        attributes = Collections.unmodifiableMap(copy);
    }

    public static Attributes empty() {
        return EMPTY;
    }

    public static Attributes from(String key, String... values) {
        return new Attributes(Map.of(key, List.of(values)));
    }

    public static Attributes from(Map<String, List<String>> attributes) {
        return attributes == null ? empty() : new Attributes(attributes);
    }

    public Attributes merge(Attributes other) {
        if (other.isEmpty()) {
            return this;
        }
        if (isEmpty()) {
            return other;
        }
        Map<String, List<String>> merged = new LinkedHashMap<>(attributes);
        other.attributes.forEach((key, value) -> merged.merge(key, value,
                (mine, theirs) -> Stream.concat(mine.stream(), theirs.stream()).toList()));
        return new Attributes(merged);
    }

    public boolean isEmpty() {
        return attributes.isEmpty();
    }

    public List<String> get(String attribute) {
        return attributes.getOrDefault(attribute, List.of());
    }

    public Attributes applyExpressions(List<EvaluatedExpression> expressions) {
        Attributes result = this;
        for (EvaluatedExpression expression : expressions) {
            result = result.applyExpression(expression);
        }
        return result;
    }

    public Attributes applyExpression(EvaluatedExpression evaluated) {
        Map<String, List<String>> applied = new LinkedHashMap<>();
        attributes.forEach((key, values) -> applied.put(key, values.stream()
                .map(a -> a.replace(evaluated.expressionRef(), evaluated.expressionResult()))
                .toList()));
        return new Attributes(applied);
    }
}
