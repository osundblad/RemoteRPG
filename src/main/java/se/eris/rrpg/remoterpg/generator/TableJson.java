package se.eris.rrpg.remoterpg.generator;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;
import se.eris.rrpg.remoterpg.generator.engine.Attributes;
import se.eris.rrpg.remoterpg.generator.engine.Parameters;
import se.eris.rrpg.remoterpg.generator.engine.table.RangeTable;
import se.eris.rrpg.remoterpg.generator.engine.table.Table;
import se.eris.rrpg.remoterpg.generator.engine.table.WeightTable;
import se.eris.rrpg.remoterpg.generator.engine.table.range.RangeTableEntry;
import se.eris.rrpg.remoterpg.generator.engine.table.weight.WeightTableEntry;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * A random table in the JSON format of the magic-item project: weighted entries and nested sub-tables. A table file
 * wraps it as {@code {"table": {...}}}. A {@code "range"} table picks the row whose range holds its {@code value}
 * instead of weighing its rows: the {@code value} expression (e.g. {@code "$value"}, read with the roll's variables),
 * or else the {@code value:N} parameter. {@code parameters} are set whenever the table is rolled (before its row is
 * picked) and {@code attributes} are added to every result of it, so no row is needed just to set them.
 */
@JsonInclude(JsonInclude.Include.NON_EMPTY)
@JsonIgnoreProperties(ignoreUnknown = true)
public record TableJson(String name,
                        String type,
                        List<String> parameters,
                        Map<String, List<String>> attributes,
                        List<EntryJson> entries,
                        List<TableJson> subTables,
                        String value) {

    public static final String TYPE_WEIGHT = "weight";
    public static final String TYPE_RANGE = "range";
    public static final String DEFAULT_TYPE = TYPE_WEIGHT;

    public TableJson {
        type = type == null ? DEFAULT_TYPE : type;
        parameters = parameters == null ? List.of() : List.copyOf(parameters);
        attributes = attributes == null ? Map.of() : attributes;
        entries = entries == null ? List.of() : List.copyOf(entries);
        subTables = subTables == null ? List.of() : List.copyOf(subTables);
    }

    public TableJson(String name, String type, List<String> parameters, Map<String, List<String>> attributes,
                     List<EntryJson> entries, List<TableJson> subTables) {
        this(name, type, parameters, attributes, entries, subTables, null);
    }

    public TableJson(String name, List<EntryJson> entries, List<TableJson> subTables) {
        this(name, null, null, null, entries, subTables);
    }

    public TableJson withName(String newName) {
        return new TableJson(newName, type, parameters, attributes, entries, subTables, value);
    }

    /** A table name as it is stored: trimmed, with spaces as underscores (the UI shows underscores as spaces). */
    public static String tableName(String name) {
        return name == null ? null : name.strip().replaceAll("\\s", "_");
    }

    /** The table with its own and its sub-tables' names as {@link #tableName(String)} stores them. */
    public TableJson withTableNames() {
        return new TableJson(tableName(name), type, parameters, attributes, entries,
                subTables.stream().map(TableJson::withTableNames).toList(), value);
    }

    public Table toModel() {
        String tableId = UUID.randomUUID().toString();
        final List<Table> subTables = this.subTables.stream().map(TableJson::toModel).toList();
        return switch (type) {
            case TYPE_WEIGHT -> {
                List<WeightTableEntry> entries = this.entries.stream().map(entry -> entry.toWeightTableEntry(tableId)).toList();
                yield WeightTable.from(name, entries, subTables, Parameters.parse(parameters), Attributes.from(attributes));
            }
            case TYPE_RANGE -> {
                List<RangeTableEntry> entries = this.entries.stream().map(entry -> entry.toRangeTableEntry(tableId)).toList();
                yield RangeTable.from(name, value, entries, subTables, Parameters.parse(parameters), Attributes.from(attributes));
            }
            default -> throw new IllegalArgumentException("Unknown table type: " + type);
        };
    }

    /** The file format: {@code {"table": {...}}}. */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record File(TableJson table) {
    }
}
