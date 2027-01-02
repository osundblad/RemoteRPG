package se.eris.rrpg.remoterpg;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.extension.BeforeAllCallback;
import org.junit.jupiter.api.extension.ExtensionContext;
import org.testcontainers.postgresql.PostgreSQLContainer;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;

/**
 * An empty database of its own for each migration test class, in the run's one Postgres container
 * ({@link SharedPostgres}). Registered on a static field with {@code @RegisterExtension}, it makes the database before
 * the class's tests, which migrate it with the app's migrations and write and read it with plain SQL;
 * {@link #newDatabase()} makes another for a test that has to start from nothing.
 */
public final class MigrationDatabase implements BeforeAllCallback {

    private PostgreSQLContainer postgres;
    private String url;

    /** An extension that makes the class's database before its tests. */
    public MigrationDatabase() {
    }

    private MigrationDatabase(PostgreSQLContainer postgres) {
        this.postgres = postgres;
        this.url = SharedPostgres.newDatabase("migration");
    }

    @Override
    public void beforeAll(ExtensionContext context) {
        postgres = SharedPostgres.container();
        url = SharedPostgres.newDatabase("migration");
    }

    /** Another new, empty database in the same container, for a test that migrates from the start. */
    public MigrationDatabase newDatabase() {
        url();
        return new MigrationDatabase(postgres);
    }

    /**
     * Migrates the database to the version {@code target} with the app's migrations ({@code db/migration} on the
     * classpath).
     */
    public void migrate(String target) {
        flyway(target).migrate();
    }

    /**
     * Flyway on the database, up to the version {@code target}, with the app's migrations and those of the other
     * {@code locations}.
     */
    public Flyway flyway(String target, String... locations) {
        return Flyway.configure()
                .dataSource(url(), postgres.getUsername(), postgres.getPassword())
                .target(target)
                .locations(Stream.concat(Stream.of("classpath:db/migration"), Stream.of(locations))
                        .toArray(String[]::new))
                .load();
    }

    /** Runs one SQL statement, on a connection of its own. */
    public void execute(String sql) throws SQLException {
        try (Connection c = connect(); Statement st = c.createStatement()) {
            st.execute(sql);
        }
    }

    /** What {@code row} reads from each row of the query's result, in the result's order. */
    public <T> List<T> query(String sql, Row<T> row) throws SQLException {
        List<T> rows = new ArrayList<>();
        try (Connection c = connect(); Statement st = c.createStatement(); ResultSet rs = st.executeQuery(sql)) {
            while (rs.next()) {
                rows.add(row.read(rs));
            }
        }
        return rows;
    }

    /** The first column of the query's first row as a number, as a count or a sequence's next value. */
    public long queryLong(String sql) throws SQLException {
        List<Long> values = query(sql, rs -> rs.getLong(1));
        if (values.isEmpty()) {
            throw new IllegalStateException("No row from: " + sql);
        }
        return values.getFirst();
    }

    /** Each row's first column mapped to its second, both as text, in the result's order. */
    public Map<String, String> queryMap(String sql) throws SQLException {
        Map<String, String> map = new LinkedHashMap<>();
        for (String[] pair : query(sql, rs -> new String[] {rs.getString(1), rs.getString(2)})) {
            map.put(pair[0], pair[1]);
        }
        return map;
    }

    /** Reads what a test needs of one row of a query's result. */
    @FunctionalInterface
    public interface Row<T> {

        /** What the row at the result set's cursor holds. */
        T read(ResultSet rs) throws SQLException;
    }

    private Connection connect() throws SQLException {
        return DriverManager.getConnection(url(), postgres.getUsername(), postgres.getPassword());
    }

    /** The database's JDBC URL, once it is made. */
    private String url() {
        if (url == null) {
            throw new IllegalStateException("No database yet: register the extension on a static field");
        }
        return url;
    }
}
