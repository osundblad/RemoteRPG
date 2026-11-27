package se.eris.rrpg.remoterpg;

import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.callback.Callback;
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
import java.util.concurrent.atomic.AtomicInteger;

/**
 * An empty database of its own for each migration test class, in the one Postgres container that all of them share in
 * a test run. Registered on a static field with {@code @RegisterExtension}, it makes the database before the class's
 * tests, which migrate it with the app's migrations and write and read it with plain SQL; {@link #newDatabase()} makes
 * another for a test that has to start from nothing. The container starts with the first class that needs it and stops
 * when the run ends.
 */
public final class MigrationDatabase implements BeforeAllCallback {

    /** Numbers the databases, so each has a name of its own in the shared container. */
    private static final AtomicInteger DATABASES = new AtomicInteger();

    private PostgreSQLContainer postgres;
    private String url;

    /** An extension that makes the class's database before its tests. */
    public MigrationDatabase() {
    }

    private MigrationDatabase(PostgreSQLContainer postgres) throws SQLException {
        this.postgres = postgres;
        this.url = createDatabase(postgres);
    }

    @Override
    public void beforeAll(ExtensionContext context) throws SQLException {
        postgres = context.getRoot().getStore(ExtensionContext.Namespace.create(MigrationDatabase.class))
                .computeIfAbsent(SharedContainer.class, _ -> new SharedContainer(), SharedContainer.class).postgres;
        url = createDatabase(postgres);
    }

    /** Another new, empty database in the same container, for a test that migrates from the start. */
    public MigrationDatabase newDatabase() throws SQLException {
        url();
        return new MigrationDatabase(postgres);
    }

    /**
     * Migrates the database to the version {@code target} with the app's migrations ({@code db/migration} on the
     * classpath), with the given Flyway callbacks (the app's guards, for one).
     */
    public void migrate(String target, Callback... callbacks) {
        Flyway.configure()
                .dataSource(url(), postgres.getUsername(), postgres.getPassword())
                .target(target)
                .callbacks(callbacks)
                .load()
                .migrate();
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

    /** Creates a new database in the container and gives its JDBC URL. */
    private static String createDatabase(PostgreSQLContainer postgres) throws SQLException {
        String name = "migration_" + DATABASES.incrementAndGet();
        try (Connection c = DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(),
                postgres.getPassword()); Statement st = c.createStatement()) {
            st.execute("CREATE DATABASE " + name);
        }
        return "jdbc:postgresql://" + postgres.getHost() + ":"
                + postgres.getMappedPort(PostgreSQLContainer.POSTGRESQL_PORT) + "/" + name;
    }

    /** The run's container, kept in the root store, which closes it (stopping the container) when the run ends. */
    private static final class SharedContainer implements AutoCloseable {

        private final PostgreSQLContainer postgres = new PostgreSQLContainer(TestcontainersConfiguration.POSTGRES);

        SharedContainer() {
            postgres.start();
        }

        @Override
        public void close() {
            postgres.stop();
        }
    }
}
