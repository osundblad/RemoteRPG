package se.eris.rrpg.remoterpg.store;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.lang.reflect.Constructor;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.RecordComponent;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Types;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import java.util.stream.Stream;

/**
 * A table of the play state and the record of its rows (see {@link Rows}): its columns are the record's components, in
 * order, in snake case ({@code originX} is {@code origin_x}). Reads rows from a result set, and gives the statements
 * and values that write them.
 *
 * @param <R> the record of a row
 */
public final class RowTable<R extends Record> {

    private final String name;
    private final Class<R> type;
    private final List<String> columns;
    private final List<String> keys;
    /** The column of a child table that holds its parent's key (a token state's {@code token_id}); null for others. */
    private final @Nullable String parentColumn;
    private final Class<?>[] types;
    private final int[] sqlTypes;
    private final Method[] accessors;
    private final Constructor<R> constructor;

    private RowTable(String name, Class<R> type, List<String> keys, @Nullable String parentColumn) {
        this.name = name;
        this.type = type;
        RecordComponent[] components = type.getRecordComponents();
        this.columns = Arrays.stream(components).map(c -> snakeCase(c.getName())).toList();
        this.types = Arrays.stream(components).map(RecordComponent::getType).toArray(Class<?>[]::new);
        this.sqlTypes = Arrays.stream(types).mapToInt(RowTable::sqlType).toArray();
        this.accessors = Arrays.stream(components).map(RecordComponent::getAccessor).toArray(Method[]::new);
        try {
            this.constructor = type.getDeclaredConstructor(types);
        } catch (NoSuchMethodException e) {
            throw new IllegalArgumentException(type + " has no canonical constructor", e);
        }
        if (!columns.containsAll(keys) || (parentColumn != null && !columns.contains(parentColumn))) {
            throw new IllegalArgumentException(name + ": unknown key column in " + keys + " or " + parentColumn);
        }
        this.keys = List.copyOf(keys);
        this.parentColumn = parentColumn;
    }

    /** A table whose rows are things of their own, with this primary key. */
    public static <R extends Record> @NonNull RowTable<R> of(String name, Class<R> type, String... keys) {
        return new RowTable<>(name, type, List.of(keys), null);
    }

    /** A table of the rows a thing has (a token's states), written again as a whole when one changes. */
    public static <R extends Record> @NonNull RowTable<R> child(String name, Class<R> type, String parentColumn) {
        return new RowTable<>(name, type, List.of(parentColumn), parentColumn);
    }

    public String name() {
        return name;
    }

    /** The record of a row. */
    public Class<R> type() {
        return type;
    }

    public List<String> columns() {
        return columns;
    }

    public List<String> keys() {
        return keys;
    }

    /** The column holding the parent's key, for a child table; null otherwise. */
    public String parentColumn() {
        return parentColumn;
    }

    /** The SQL types of the columns, in order, for the values of {@link #values}. */
    int @NonNull [] sqlTypes() {
        return sqlTypes.clone();
    }

    /** The columns, qualified with {@code alias}: for a select that joins. */
    public @NonNull String selectList(String alias) {
        return columns.stream().map(c -> alias + "." + c).collect(Collectors.joining(", "));
    }

    /** Inserts a row, or replaces every column of the row with its key. */
    @NonNull String upsert() {
        String update = columns.stream().filter(c -> !keys.contains(c)).map(c -> c + " = excluded." + c)
                .collect(Collectors.joining(", "));
        String insert = insert() + " on conflict (" + String.join(", ", keys) + ") do ";
        if (update.isEmpty()) {
            return insert + "nothing";
        }
        // A row of another campaign with the same key is left alone (and the count of rows written shows it).
        String guard = columns.contains("session_id") ? " where " + name + ".session_id = excluded.session_id" : "";
        return insert + "update set " + update + guard;
    }

    /** Replaces every column of the campaign's row with its key, and makes none (see {@link #updateValues}). */
    @NonNull String update() {
        return "update " + name + " set " + columns.stream().filter(c -> !keys.contains(c)).map(c -> c + " = ?")
                .collect(Collectors.joining(", "))
                + " where " + updateBy().stream().map(c -> c + " = ?").collect(Collectors.joining(" and "));
    }

    /** The values of a row for {@link #update}. */
    Object[] updateValues(R row) {
        Object[] values = values(row);
        return updateColumns().mapToObj(i -> values[i]).toArray();
    }

    /** The SQL types of {@link #updateValues}. */
    int @NonNull [] updateTypes() {
        return updateColumns().map(i -> sqlTypes[i]).toArray();
    }

    /** The columns an update takes its values from: all but the key, then those the row is found by. */
    private IntStream updateColumns() {
        return IntStream.concat(IntStream.range(0, columns.size()).filter(i -> !keys.contains(columns.get(i))),
                updateBy().stream().mapToInt(columns::indexOf));
    }

    private List<String> updateBy() {
        return ofCampaign() ? Stream.concat(keys.stream(), Stream.of("session_id")).toList() : keys;
    }

    @NonNull String insert() {
        return "insert into " + name + " (" + String.join(", ", columns) + ") values ("
                + columns.stream().map(_ -> "?").collect(Collectors.joining(", ")) + ")";
    }

    /** Deletes the row with a key (one column), or for a child table every row of a parent. */
    @NonNull String deleteByKey() {
        return "delete from " + name + " where " + (parentColumn != null ? parentColumn : keys.getFirst()) + " = ?";
    }

    /** Whether the table's rows say which campaign they are of. */
    boolean ofCampaign() {
        return parentColumn == null && columns.contains("session_id");
    }

    /**
     * Deletes the row with a key (one column) if it is the campaign's: a row another campaign has under the same key
     * stays. For a table without a campaign column, as {@link #deleteByKey}.
     */
    @NonNull String deleteInCampaign() {
        return ofCampaign() ? deleteByKey() + " and session_id = ?" : deleteByKey();
    }

    /** The values of a row to write, in column order. */
    Object[] values(R row) {
        Object[] values = new Object[accessors.length];
        for (int i = 0; i < accessors.length; i++) {
            Object value = component(row, i);
            values[i] = value instanceof Instant instant ? OffsetDateTime.ofInstant(instant, ZoneOffset.UTC) : value;
        }
        return values;
    }

    /** The value of a column of a row. */
    Object value(R row, String column) {
        int index = columns.indexOf(column);
        if (index < 0) {
            throw new IllegalArgumentException(name + " has no column " + column);
        }
        return component(row, index);
    }

    /** The row with one column's value replaced. */
    R with(R row, String column, Object value) {
        int index = columns.indexOf(column);
        if (index < 0) {
            throw new IllegalArgumentException(name + " has no column " + column);
        }
        Object[] values = new Object[accessors.length];
        for (int i = 0; i < accessors.length; i++) {
            values[i] = i == index ? value : component(row, i);
        }
        return construct(values);
    }

    /** The row of these values, in column order. */
    private R construct(Object[] values) {
        try {
            return constructor.newInstance(values);
        } catch (InstantiationException | IllegalAccessException | InvocationTargetException e) {
            throw new IllegalStateException(e);
        }
    }

    private Object component(R row, int index) {
        try {
            return accessors[index].invoke(row);
        } catch (IllegalAccessException | InvocationTargetException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Reads the row at the result set's cursor, whose columns are this table's in order, starting at the first. */
    public R read(ResultSet rs) throws SQLException {
        Object[] values = new Object[types.length];
        for (int i = 0; i < types.length; i++) {
            values[i] = read(rs, i + 1, types[i]);
        }
        return construct(values);
    }

    private static @Nullable Object read(ResultSet rs, int column, Class<?> type) throws SQLException {
        if (type == UUID.class) {
            return rs.getObject(column, UUID.class);
        } else if (type == String.class) {
            return rs.getString(column);
        } else if (type == int.class) {
            return rs.getInt(column);
        } else if (type == Integer.class) {
            int value = rs.getInt(column);
            return rs.wasNull() ? null : value;
        } else if (type == double.class) {
            return rs.getDouble(column);
        } else if (type == Double.class) {
            double value = rs.getDouble(column);
            return rs.wasNull() ? null : value;
        } else if (type == boolean.class) {
            return rs.getBoolean(column);
        } else if (type == long.class) {
            return rs.getLong(column);
        } else if (type == Instant.class) {
            OffsetDateTime value = rs.getObject(column, OffsetDateTime.class);
            return value == null ? null : value.toInstant();
        } else if (type == byte[].class) {
            return rs.getBytes(column);
        }
        throw new IllegalArgumentException("No column type for " + type);
    }

    private static int sqlType(Class<?> type) {
        if (type == UUID.class) {
            return Types.OTHER;
        } else if (type == String.class) {
            return Types.VARCHAR;
        } else if (type == int.class || type == Integer.class) {
            return Types.INTEGER;
        } else if (type == double.class || type == Double.class) {
            return Types.DOUBLE;
        } else if (type == boolean.class) {
            return Types.BOOLEAN;
        } else if (type == long.class) {
            return Types.BIGINT;
        } else if (type == Instant.class) {
            return Types.TIMESTAMP_WITH_TIMEZONE;
        } else if (type == byte[].class) {
            return Types.BINARY;
        }
        throw new IllegalArgumentException("No column type for " + type);
    }

    /** {@code originX} as {@code origin_x}, {@code x1} as {@code x1}. */
    static @NonNull String snakeCase(String camelCase) {
        StringBuilder snake = new StringBuilder();
        for (char c : camelCase.toCharArray()) {
            if (Character.isUpperCase(c)) {
                snake.append('_').append(Character.toLowerCase(c));
            } else {
                snake.append(c);
            }
        }
        return snake.toString();
    }

    @Override
    public String toString() {
        return name;
    }
}
