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
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * One row of a {@link TableJson}. Without a weight it weighs 1. {@code limit} caps how often this row comes up in one
 * roll; {@code limits} share a cap between rows: {@code "a"} or {@code "t:a"} within the table, {@code "g:a"} across
 * all tables. A {@code fallback} row of a weight table is no part of the draw: it comes up only when the other rows
 * weigh nothing in the roll (their weights, weight mods and limits leave none).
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
                        Boolean fallback
) {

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
                    Parameters.parse(parameters), Expressions.from(expressions));
        }
        return WeightTableEntry.from(id, weightOrDefault(), new EvaluatableString(result), Attributes.from(attributes),
                WeightMods.from(weightMods), Parameters.parse(parameters), Expressions.from(expressions),
                computeLimits(id, tableId));
    }

    public RangeTableEntry toRangeTableEntry(String tableId) {
        String id = UUID.randomUUID().toString();
        return RangeTableEntry.from(id, IntRange.parse(range), new EvaluatableString(result), Attributes.from(attributes),
                Parameters.parse(parameters), Expressions.from(expressions),
                computeLimits(id, tableId));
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
