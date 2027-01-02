package se.eris.rrpg.remoterpg.config;

import lombok.extern.slf4j.Slf4j;
import org.flywaydb.core.Flyway;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.boot.flyway.autoconfigure.FlywayMigrationStrategy;
import org.springframework.stereotype.Component;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.IntStream;

/**
 * Takes over the databases from before the baseline: the migrations V1 to V144 were replaced by one,
 * {@code V144__baseline.sql}, and Flyway refuses a database whose history names migrations that are not there. Before
 * Flyway migrates, the history of a database that ran exactly those 144 is replaced by one line, which says that the
 * database starts from a baseline at V144, so Flyway leaves the baseline's file out and runs only what comes after it.
 * Nothing but the history changes, and a version from before the baseline still starts on the database.
 * <p>
 * A database with some of them only (a backup restored from long ago) is refused with what to do about it, and left as
 * it is: the last version before the baseline brings it to V144. A new database, and one taken over already, are left to
 * Flyway.
 */
@Slf4j
@Component
public class BaselinedHistory implements FlywayMigrationStrategy {

    /** The version the baseline brings a new database to, and the last of the migrations it replaced. */
    static final int BASELINE = 144;

    /**
     * Flyway's checksum of the migration V144 the baseline replaced, {@code V144__wall_bends.sql}: a history with
     * another is not from RemoteRPG's {@code main}.
     */
    static final int LAST_CHECKSUM = -1621926801;

    /** A line of Flyway's history; the version is null for what has none, and the checksum for a Java migration. */
    private record Line(@Nullable String version, @Nullable Integer checksum, boolean success) {
    }

    @Override
    public void migrate(@NonNull Flyway flyway) {
        takeOver(flyway.getConfiguration().getDataSource());
        flyway.migrate();
    }

    /** In one transaction, with the history locked: it is the old one or the new one, never something between. */
    private static void takeOver(@NonNull DataSource database) {
        try (Connection connection = database.getConnection()) {
            boolean autoCommit = connection.getAutoCommit();
            connection.setAutoCommit(false);
            try (Statement statement = connection.createStatement()) {
                if (hasHistory(statement)) {
                    takeOver(statement);
                }
                connection.commit();
            } catch (SQLException | RuntimeException e) {
                connection.rollback();
                throw e;
            } finally {
                connection.setAutoCommit(autoCommit);
            }
        } catch (SQLException e) {
            throw new IllegalStateException("Could not read or replace the history of the database's migrations", e);
        }
    }

    private static boolean hasHistory(@NonNull Statement statement) throws SQLException {
        try (ResultSet found = statement.executeQuery("SELECT to_regclass('flyway_schema_history') IS NOT NULL")) {
            return found.next() && found.getBoolean(1);
        }
    }

    private static void takeOver(@NonNull Statement statement) throws SQLException {
        statement.execute("LOCK TABLE flyway_schema_history IN SHARE ROW EXCLUSIVE MODE");
        List<Line> history = history(statement);
        if (history.stream().noneMatch(line -> "1".equals(line.version()))) {
            return;
        }
        if (!isComplete(history)) {
            throw new IllegalStateException(("The database has not run exactly the migrations V1 to V%1$d (the last it ran"
                    + " is V%2$s), which this version of RemoteRPG starts from. Nothing was changed. Start the last"
                    + " version before the baseline on it first, which brings it to V%1$d: see \"A database from before"
                    + " the baseline\" in the README").formatted(BASELINE, history.getLast().version()));
        }
        statement.executeUpdate("DELETE FROM flyway_schema_history");
        // As Flyway's own baseline command writes it
        statement.executeUpdate("INSERT INTO flyway_schema_history (installed_rank, version, description, type, script,"
                + " checksum, installed_by, execution_time, success) VALUES (1, '" + BASELINE
                + "', '<< Flyway Baseline >>', 'BASELINE', '<< Flyway Baseline >>', NULL, current_user, 0, true)");
        log.info("The database's {} migrations are replaced in its history by the baseline at V{}", BASELINE, BASELINE);
    }

    private static @NonNull List<Line> history(@NonNull Statement statement) throws SQLException {
        List<Line> history = new ArrayList<>();
        try (ResultSet rows = statement.executeQuery(
                "SELECT version, checksum, success FROM flyway_schema_history ORDER BY installed_rank")) {
            while (rows.next()) {
                history.add(new Line(rows.getString(1), rows.getObject(2, Integer.class), rows.getBoolean(3)));
            }
        }
        return history;
    }

    /** Whether the history is V1 to V144, each once and done, in any order, with the V144 the baseline replaced. */
    private static boolean isComplete(@NonNull List<Line> history) {
        List<String> versions = IntStream.rangeClosed(1, BASELINE).mapToObj(Integer::toString).sorted().toList();
        return history.stream().allMatch(Line::success)
                && history.stream().map(line -> String.valueOf(line.version())).sorted().toList().equals(versions)
                && history.stream().anyMatch(line -> Integer.toString(BASELINE).equals(line.version())
                        && Integer.valueOf(LAST_CHECKSUM).equals(line.checksum()));
    }
}
