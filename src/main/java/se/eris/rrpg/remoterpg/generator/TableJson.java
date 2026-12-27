package se.eris.rrpg.remoterpg.generator;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.generator.engine.Attributes;
import se.eris.rrpg.remoterpg.generator.engine.Parameters;
import se.eris.rrpg.remoterpg.generator.engine.table.RangeTable;
import se.eris.rrpg.remoterpg.generator.engine.table.Table;
import se.eris.rrpg.remoterpg.generator.engine.table.WeightTable;
import se.eris.rrpg.remoterpg.generator.engine.table.range.RangeTableEntry;
import se.eris.rrpg.remoterpg.generator.engine.table.weight.WeightTableEntry;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.IntStream;

/**
 * A random table in the JSON format of the magic-item project: weighted entries and nested sub-tables. A table file
 * wraps it as {@code {"table": {...}}}. A {@code "range"} table picks the row whose range holds its {@code value}
 * instead of weighing its rows: {@code value} names the variable it looks up ({@code "STO"}; {@code "$STO"} is read
 * the same), or {@code value} when it has none. {@code parameters} are set whenever the table is rolled (before its row is
 * picked) and {@code attributes} are added to every result of it, so no row is needed just to set them.
 */
@JsonInclude(JsonInclude.Include.NON_EMPTY)
@JsonIgnoreProperties(ignoreUnknown = true)
public record TableJson(String name,
                        List<String> labels,
                        String type,
                        List<String> parameters,
                        Map<String, List<String>> attributes,
                        List<EntryJson> entries,
                        List<TableJson> subTables,
                        String value) {

    public static final String TYPE_WEIGHT = "weight";
    public static final String TYPE_RANGE = "range";
    public static final String DEFAULT_TYPE = TYPE_WEIGHT;

    /**
     * Lists keep a null element as written, so that {@link TableValidator} can say where it is rather than failing.
     * The labels, which say what the table is for finding it (only a project's own tables', not its sub-tables', are
     * read), are kept trimmed, once each whatever their case, as first written; blank ones are left out.
     */
    public TableJson {
        labels = labels(labels);
        type = type == null ? DEFAULT_TYPE : type;
        parameters = copy(parameters);
        attributes = attributes == null ? Map.of() : attributes;
        entries = copy(entries);
        subTables = copy(subTables);
    }

    private static @NonNull List<String> labels(@Nullable List<String> labels) {
        if (labels == null) {
            return List.of();
        }
        Set<String> seen = new HashSet<>();
        return labels.stream()
                .filter(Objects::nonNull)
                .map(String::strip)
                .filter(label -> !label.isEmpty() && seen.add(label.toLowerCase(Locale.ROOT)))
                .toList();
    }

    private static <T> @NonNull List<T> copy(@Nullable List<T> list) {
        // Not List.copyOf, which refuses nulls: an uploaded table may hold them, and TableValidator says so.
        //noinspection Java9CollectionFactory
        return list == null ? List.of() : Collections.unmodifiableList(new ArrayList<>(list));
    }

    public TableJson(String name, List<EntryJson> entries, List<TableJson> subTables) {
        this(name, null, null, null, entries, subTables, null);
    }

    /** A table without labels. */
    public TableJson(String name, String type, List<String> parameters, Map<String, List<String>> attributes,
                     List<EntryJson> entries, List<TableJson> subTables, String value) {
        this(name, null, type, parameters, attributes, entries, subTables, value);
    }

    public @NonNull TableJson withName(String newName) {
        return new TableJson(newName, labels, type, parameters, attributes, entries, subTables, value);
    }

    /** A table name as it is stored: trimmed, with spaces as underscores (the UI shows underscores as spaces). */
    public static @Nullable String tableName(@Nullable String name) {
        return name == null ? null : name.strip().replaceAll("\\s", "_");
    }

    /** The table with its own and its sub-tables' names as {@link #tableName(String)} stores them. */
    public @NonNull TableJson withTableNames() {
        return new TableJson(tableName(name), labels, type, parameters, attributes, entries,
                subTables.stream().map(sub -> sub == null ? null : sub.withTableNames()).toList(), value);
    }

    /**
     * What the table gives, as its project's search finds it, one line each: its attributes ({@code kind: path}), its
     * rows' results and attributes, then each sub-table's name (with spaces, as the UI shows it) and its lines. Weights,
     * ranges, parameters and expressions are left out: they say how the table rolls, not what it gives.
     */
    public List<String> searchLines() {
        List<String> lines = new ArrayList<>();
        addAttributes(lines, attributes);
        for (EntryJson entry : entries) {
            if (entry != null) {
                if (entry.result() != null && !entry.result().isBlank()) {
                    lines.add(entry.result());
                }
                addAttributes(lines, entry.attributes());
            }
        }
        for (TableJson sub : subTables) {
            if (sub != null) {
                if (sub.name() != null) {
                    lines.add(sub.name().replace('_', ' '));
                }
                lines.addAll(sub.searchLines());
            }
        }
        return lines;
    }

    private static void addAttributes(List<String> lines, @Nullable Map<String, List<String>> attributes) {
        if (attributes != null) {
            attributes.forEach((key, values) -> lines.add(values == null || values.isEmpty() ? key
                    : key + ": " + String.join(", ", values.stream().map(String::valueOf).toList())));
        }
    }

    /** How many rows the table has, with those of its sub-tables. */
    public int rows() {
        return entries.size() + subTables.stream().mapToInt(sub -> sub == null ? 0 : sub.rows()).sum();
    }

    /** Whether a row of the table, or of one of its sub-tables, has the form filled in. */
    public boolean rollsForm(String form) {
        return entries.stream().anyMatch(e -> e != null && e.forms() != null && e.forms().containsKey(form))
                || subTables.stream().anyMatch(sub -> sub != null && sub.rollsForm(form));
    }

    /** The table with a form that its rows, or its sub-tables', have filled in under another name. */
    public @NonNull TableJson withFormRenamed(String from, String to) {
        return new TableJson(name, labels, type, parameters, attributes,
                entries.stream().map(e -> e == null ? null : e.withFormRenamed(from, to)).toList(),
                subTables.stream().map(sub -> sub == null ? null : sub.withFormRenamed(from, to)).toList(), value);
    }

    public Table toModel() {
        String tableId = UUID.randomUUID().toString();
        final List<Table> subTables = this.subTables.stream().map(TableJson::toModel).toList();
        return switch (type) {
            case TYPE_WEIGHT -> {
                List<WeightTableEntry> entries = IntStream.range(0, this.entries.size())
                        .mapToObj(i -> this.entries.get(i).toWeightTableEntry(tableId, i)).toList();
                yield WeightTable.from(name, entries, subTables, Parameters.parse(parameters),
                        Attributes.from(attributes));
            }
            case TYPE_RANGE -> {
                List<RangeTableEntry> entries = IntStream.range(0, this.entries.size())
                        .mapToObj(i -> this.entries.get(i).toRangeTableEntry(tableId, i)).toList();
                yield RangeTable.from(name, value, entries, subTables, Parameters.parse(parameters),
                        Attributes.from(attributes));
            }
            default -> throw new IllegalArgumentException("Unknown table type: " + type);
        };
    }

    /** The file format: {@code {"table": {...}}}. */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record File(TableJson table) {
    }
}
