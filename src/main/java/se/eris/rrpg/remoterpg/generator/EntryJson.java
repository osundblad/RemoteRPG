package se.eris.rrpg.remoterpg.generator;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;
import se.eris.rrpg.remoterpg.generator.engine.Attributes;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatableString;
import se.eris.rrpg.remoterpg.generator.engine.Expressions;
import se.eris.rrpg.remoterpg.generator.engine.Limit;
import se.eris.rrpg.remoterpg.generator.engine.Limits;
import se.eris.rrpg.remoterpg.generator.engine.Parameters;
import se.eris.rrpg.remoterpg.generator.engine.WeightMods;
import se.eris.rrpg.remoterpg.generator.engine.table.range.IntRange;
import se.eris.rrpg.remoterpg.generator.engine.table.range.RangeTableEntry;
import se.eris.rrpg.remoterpg.generator.engine.table.weight.WeightTableEntry;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * One row of a {@link TableJson}. Without a weight it weighs 1. {@code limit} caps how often this row comes up in one
 * roll; {@code limits} share a cap between rows: {@code "a"} or {@code "t:a"} within the table, {@code "g:a"} across
 * all tables. A {@code fallback} row of a weight table is no part of the draw: it comes up only when the other rows
 * weigh nothing in the roll (their weights, weight mods and limits leave none). {@code forms} are filled in when the
 * row is rolled: by name, an expression for how many times ({@code "orc.yaml": "$1"}).
 */
@JsonInclude(JsonInclude.Include.NON_EMPTY)
@JsonIgnoreProperties(ignoreUnknown = true)
public record EntryJson(Integer weight,
                        String range,
                        String result,
                        Map<String, List<String>> attributes,
                        Map<String, String> weightMods,
                        List<String> parameters,
                        List<String> expressions,
                        Integer limit,
                        Map<String, Integer> limits,
                        Boolean fallback,
                        Map<String, String> forms
) {

    /** A row without forms, as rows were before there were any. */
    public EntryJson(Integer weight, String range, String result, Map<String, List<String>> attributes,
                     Map<String, String> weightMods, List<String> parameters, List<String> expressions, Integer limit,
                     Map<String, Integer> limits, Boolean fallback) {
        this(weight, range, result, attributes, weightMods, parameters, expressions, limit, limits, fallback, null);
    }

    /** A row that is no fallback, as rows were before there were any. */
    public EntryJson(Integer weight, String range, String result, Map<String, List<String>> attributes,
                     Map<String, String> weightMods, List<String> parameters, List<String> expressions, Integer limit,
                     Map<String, Integer> limits) {
        this(weight, range, result, attributes, weightMods, parameters, expressions, limit, limits, null);
    }

    /** Whether this is the table's fallback row (not named as a getter, which the JSON would take for a property). */
    public boolean fallsBack() {
        return Boolean.TRUE.equals(fallback);
    }

    public int weightOrDefault() {
        return weight == null ? 1 : weight;
    }

    public WeightTableEntry toWeightTableEntry(String tableId) {
        String id = UUID.randomUUID().toString();
        if (fallsBack()) {
            return WeightTableEntry.fallback(id, new EvaluatableString(result), Attributes.from(attributes),
                    Parameters.parse(parameters), Expressions.from(expressions), formCounts());
        }
        return WeightTableEntry.from(id, weightOrDefault(), new EvaluatableString(result), Attributes.from(attributes),
                WeightMods.from(weightMods), Parameters.parse(parameters), Expressions.from(expressions),
                computeLimits(id, tableId), formCounts());
    }

    public RangeTableEntry toRangeTableEntry(String tableId) {
        String id = UUID.randomUUID().toString();
        return RangeTableEntry.from(id, IntRange.parse(range), new EvaluatableString(result), Attributes.from(attributes),
                Parameters.parse(parameters), Expressions.from(expressions),
                computeLimits(id, tableId), formCounts());
    }

    /** The row with a form it has filled in under another name; as it is when it does not have that form filled in. */
    EntryJson withFormRenamed(String from, String to) {
        if (forms == null || !forms.containsKey(from)) {
            return this;
        }
        Map<String, String> renamed = new LinkedHashMap<>();
        forms.forEach((form, count) -> renamed.merge(form.equals(from) ? to : form, count == null ? "" : count,
                (a, b) -> "(%s) + (%s)".formatted(a, b)));
        return new EntryJson(weight, range, result, attributes, weightMods, parameters, expressions, limit, limits,
                fallback, renamed);
    }

    private Map<String, String> formCounts() {
        if (forms == null) {
            return Map.of();
        }
        Map<String, String> counts = new LinkedHashMap<>();
        forms.forEach((form, count) -> {
            if (count != null) {
                counts.put(form, count);
            }
        });
        return counts;
    }

    private Limits computeLimits(String id, String tableId) {
        List<Limit> modelLimits = new ArrayList<>();
        if (limit != null) {
            modelLimits.add(Limit.of(id, limit));
        }
        if (limits != null) {
            limits.forEach((key, value) -> {
                if (value == null) {
                    return;
                }
                String scoped;
                if (key.startsWith("t:") || key.startsWith("table:")) {
                    scoped = tableId + key.substring(key.indexOf(':'));
                } else if (key.startsWith("g:") || key.startsWith("global:")) {
                    scoped = "global" + key.substring(key.indexOf(':'));
                } else {
                    scoped = tableId + ":" + key;
                }
                modelLimits.add(Limit.of(scoped, value));
            });
        }
        return Limits.from(modelLimits);
    }

}
