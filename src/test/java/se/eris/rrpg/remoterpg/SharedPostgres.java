package se.eris.rrpg.remoterpg;

import org.testcontainers.postgresql.PostgreSQLContainer;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * The one Postgres container of a test run, which every Spring context of the tests
 * ({@link TestcontainersConfiguration}) and every migration test ({@link MigrationDatabase}) makes a database of its
 * own in. It starts when the first one asks for it and is not stopped: Testcontainers removes it when the run's JVM
 * ends, after the Spring contexts, which write what they still hold when they close, have closed.
 */
public final class SharedPostgres {

    /**
     * Enough connections for every context's pool (ten each) and the migration tests beside them; Postgres allows a
     * hundred unless told otherwise. Writing to disk is left to the operating system, as Testcontainers does.
     */
    private static final String[] COMMAND = {"postgres", "-c", "fsync=off", "-c", "max_connections=500"};

    /** Numbers the databases, so each has a name of its own in the container. */
    private static final AtomicInteger DATABASES = new AtomicInteger();

    private static PostgreSQLContainer postgres;

    private SharedPostgres() {
    }

    /**
     * A new container of the tests' Postgres, not started, which other devices on the network cannot reach: its user
     * is Testcontainers' own, whose password everybody knows, and may do anything in it.
     */
    static PostgreSQLContainer onThisMachineOnly() {
        return new PostgreSQLContainer(TestcontainersConfiguration.POSTGRES)
                .withCreateContainerCmdModifier(DevContainersConfiguration::onThisMachineOnly);
    }

    /** The run's container, started by the first call. */
    public static synchronized PostgreSQLContainer container() {
        if (postgres == null) {
            PostgreSQLContainer started = onThisMachineOnly().withCommand(COMMAND);
            started.start();
            postgres = started;
        }
        return postgres;
    }

    /** Creates a new, empty database in the container, named with the prefix and a number, and gives its JDBC URL. */
    public static String newDatabase(String prefix) {
        PostgreSQLContainer container = container();
        String name = prefix + "_" + DATABASES.incrementAndGet();
        try (Connection c = DriverManager.getConnection(container.getJdbcUrl(), container.getUsername(),
                container.getPassword()); Statement st = c.createStatement()) {
            st.execute("CREATE DATABASE " + name);
        } catch (SQLException e) {
            throw new IllegalStateException("Could not create the database " + name, e);
        }
        return "jdbc:postgresql://" + container.getHost() + ":"
                + container.getMappedPort(PostgreSQLContainer.POSTGRESQL_PORT) + "/" + name;
    }
}
