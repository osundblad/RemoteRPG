package se.eris.rrpg.remoterpg.generator;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;
import se.eris.rrpg.remoterpg.generator.engine.Table;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * A random table in the JSON format of the magic-item project: weighted entries and nested sub-tables. A table file
 * wraps it as {@code {"table": {...}}}.
 */
@JsonInclude(JsonInclude.Include.NON_EMPTY)
@JsonIgnoreProperties(ignoreUnknown = true)
public record TableJson(String name, List<EntryJson> entries, List<TableJson> subTables) {

    public TableJson {
        entries = entries == null ? List.of() : List.copyOf(entries);
        subTables = subTables == null ? List.of() : List.copyOf(subTables);
    }

    public TableJson withName(String newName) {
        return new TableJson(newName, entries, subTables);
    }

    public Table toModel() {
        String tableId = UUID.randomUUID().toString();
        return Table.from(name,
                entries.stream().map(entry -> entry.toModel(tableId)).toList(),
                Optional.ofNullable(subTables).orElse(List.of()).stream().map(TableJson::toModel).toList());
    }

    /** The file format: {@code {"table": {...}}}. */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record File(TableJson table) {
    }
}
