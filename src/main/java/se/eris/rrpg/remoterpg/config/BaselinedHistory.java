package se.eris.rrpg.remoterpg.config;

import lombok.extern.slf4j.Slf4j;
import org.flywaydb.core.Flyway;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.boot.flyway.autoconfigure.FlywayMigrationStrategy;
import org.springframework.stereotype.Component;

import javax.sql.DataSource;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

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
     * The SHA-256 of the history the migrations V1 to V144 of RemoteRPG's {@code main} leave, made of its
     * {@linkplain Line#text lines}, sorted, with a line feed between them. Flyway compares each migration's checksum
     * with its file, which is gone here: a database one of them ran on in another form is refused, as it was before.
     */
    private static final String OLD_HISTORY = "d3fdadf2304b0204ba8d4bd5f4c19cad95fe9c2fa27ee471a81d15ed263db1b4";

    /** What the refusal shows of a version, which a crafted backup can fill with anything: a plain number only. */
    private static final Pattern NUMBER = Pattern.compile("[0-9]{1,9}");

    /** A line of Flyway's history; the version is null for what has none, and the checksum for a Java migration. */
    private record Line(@Nullable String version, @Nullable String type, @Nullable Integer checksum, boolean success) {

        /** The version, the type and the checksum ({@code -} for none), with a space between them. */
        private @NonNull String text() {
            return version + " " + type + " " + (checksum == null ? "-" : checksum);
        }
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
                    + " is %2$s), which this version of RemoteRPG starts from. Nothing was changed. Start the last"
                    + " version before the baseline on it first, which brings it to V%1$d: see \"A database from before"
                    + " the baseline\" in docs/production.md").formatted(BASELINE, shown(history.getLast().version())));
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
                "SELECT version, type, checksum, success FROM flyway_schema_history ORDER BY installed_rank")) {
            while (rows.next()) {
                history.add(new Line(rows.getString(1), rows.getString(2), rows.getObject(3, Integer.class),
                        rows.getBoolean(4)));
            }
        }
        return history;
    }

    private static @NonNull String shown(@Nullable String version) {
        return version != null && NUMBER.matcher(version).matches() ? "V" + version : "one without a number";
    }

    /** Whether the history is that of V1 to V144, each once, done, and the one the baseline replaced. */
    private static boolean isComplete(@NonNull List<Line> history) {
        String lines = history.stream().map(Line::text).sorted().collect(Collectors.joining("\n"));
        return history.stream().allMatch(Line::success) && OLD_HISTORY.equals(sha256(lines));
    }

    private static @NonNull String sha256(@NonNull String text) {
        try {
            return HexFormat.of().formatHex(
                    MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("Every Java has SHA-256", e);
        }
    }
}
