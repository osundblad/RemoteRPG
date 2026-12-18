package se.eris.rrpg.remoterpg.generator;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;
import org.jspecify.annotations.NonNull;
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

    /**
     * The row of a weight table.
     *
     * @param tableId the table's id in the roll, which scopes the limits of its rows
     * @param index   where the row is in the table, which with the table's id keys the row's own limit
     */
    public WeightTableEntry toWeightTableEntry(String tableId, int index) {
        if (fallsBack()) {
            return WeightTableEntry.fallback(new EvaluatableString(result), Attributes.from(attributes),
                    Parameters.parse(parameters), Expressions.from(expressions), formCounts());
        }
        return WeightTableEntry.from(weightOrDefault(), new EvaluatableString(result), Attributes.from(attributes),
                WeightMods.from(weightMods), Parameters.parse(parameters), Expressions.from(expressions),
                computeLimits(tableId, index), formCounts());
    }

    /** The row of a range table; the parameters are those of {@link #toWeightTableEntry}. */
    public RangeTableEntry toRangeTableEntry(String tableId, int index) {
        return RangeTableEntry.from(IntRange.parse(range), new EvaluatableString(result), Attributes.from(attributes),
                Parameters.parse(parameters), Expressions.from(expressions), computeLimits(tableId, index),
                formCounts());
    }

    /** The row with a form it has filled in under another name; as it is when it does not have that form filled in. */
    @NonNull EntryJson withFormRenamed(String from, String to) {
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

    /**
     * The row's limits, keyed as the rows that share them do: its own by the table and its place in it ({@code #}
     * never starts a shared one's scope), a shared one by the table ({@code t:} or none) or by every table
     * ({@code g:}).
     */
    private Limits computeLimits(String tableId, int index) {
        List<Limit> modelLimits = new ArrayList<>();
        if (limit != null) {
            modelLimits.add(Limit.of(tableId + "#" + index, limit));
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
