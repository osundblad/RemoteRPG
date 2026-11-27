package se.eris.rrpg.remoterpg;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.Container.ExecResult;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.MountableFile;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.Statement;
import java.time.Duration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

/**
 * backup/backup.sh as the backup service runs it (docker-compose.yaml), in the Postgres image of that service, until
 * it has started up: how it finds the state a backup cut short left behind when it starts.
 */
class BackupScriptTests {

    private static final String SCRIPT = "/backup.sh";
    private static final String PART = "/backups/local/.remoterpg-2026-11-20-0400.dump.part";
    /** Where the script's standard output goes, and its process id. */
    private static final String OUTPUT = "/tmp/backup.out";
    private static final String PID = "/tmp/backup.pid";

    static PostgreSQLContainer postgres;

    @BeforeAll
    static void start() {
        postgres = new PostgreSQLContainer(TestcontainersConfiguration.POSTGRES)
                .withDatabaseName("remoterpg")
                .withEnv("PGDATABASE", "remoterpg")
                .withEnv("PGUSER", "test")
                .withEnv("PGTZ", "UTC")
                // A nightly backup is due from midnight, and the state is of one started since: none starts here
                .withEnv("BACKUP_HOUR", "0")
                .withCopyFileToContainer(MountableFile.forHostPath("backup/backup.sh"), SCRIPT)
                // An init process as the container's first, which takes over the script once its shell has gone and
                // reaps it when it is stopped. Postgres would otherwise: it takes an unknown child's end for a crash
                // and restarts, refusing connections meanwhile.
                .withCreateContainerCmdModifier(cmd -> cmd.getHostConfig().withInit(true));
        postgres.start();
        // The database as the app leaves it, with backup_state as the latest migrations make it
        Flyway.configure()
                .dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
                .load()
                .migrate();
    }

    @AfterAll
    static void stop() {
        postgres.stop();
    }

    /** The state's one row as the migration that made it left it: no backup yet. */
    @BeforeEach
    void freshState() throws Exception {
        execute("DELETE FROM backup_state");
        execute("INSERT INTO backup_state (id) VALUES (1)");
        postgres.execInContainer("sh", "-c", "rm -rf /backups && mkdir -p /backups/local /backups/google-drive");
    }

    @Test
    void aBackupCutShortIsSaidToHaveFailed_andItsHalfWrittenFileRemoved() throws Exception {
        execute("UPDATE backup_state SET last_started_at = now(), last_destination = 'LOCAL' WHERE id = 1");
        postgres.execInContainer("touch", PART);

        String run = runUntil("seen_at IS NOT NULL");

        assertThat(run).contains("did not finish");
        assertThat(value("SELECT last_succeeded::text FROM backup_state")).isEqualTo("false");
        assertThat(value("SELECT (last_finished_at IS NOT NULL)::text FROM backup_state")).isEqualTo("true");
        assertThat(value("SELECT last_message FROM backup_state")).contains("Interrupted");
        assertThat(postgres.execInContainer("test", "-e", PART).getExitCode()).isNotZero();
    }

    @Test
    void aBackupThatFinishedIsLeftAsItWas() throws Exception {
        execute("UPDATE backup_state SET last_started_at = now(), last_finished_at = now(), last_succeeded = true,"
                + " last_file = 'remoterpg-2026-11-20-0400.dump' WHERE id = 1");

        String run = runUntil("seen_at IS NOT NULL");

        assertThat(run).doesNotContain("did not finish");
        assertThat(value("SELECT last_succeeded::text FROM backup_state")).isEqualTo("true");
        assertThat(value("SELECT last_message FROM backup_state")).isNull();
        assertThat(value("SELECT last_file FROM backup_state")).isEqualTo("remoterpg-2026-11-20-0400.dump");
    }

    /** With no backup yet the nightly one is due at once, and starts: how it goes, it is not one cut short. */
    @Test
    void noBackupYetIsNoneCutShort() throws Exception {
        String run = runUntil("last_finished_at IS NOT NULL");

        assertThat(run).doesNotContain("did not finish");
        assertThat(value("SELECT coalesce(last_message, '') FROM backup_state")).doesNotContain("Interrupted");
        assertThat(value("SELECT (seen_at IS NOT NULL)::text FROM backup_state")).isEqualTo("true"); // it did start
    }

    /**
     * Starts the script, waits until backup_state meets the condition (the script has started up and looked whether a
     * backup is due: {@code seen_at IS NOT NULL}, say), and stops it. What it wrote to its standard output.
     */
    private static String runUntil(String condition) throws Exception {
        ExecResult started = postgres.execInContainer("sh", "-c",
                "nohup sh " + SCRIPT + " > " + OUTPUT + " 2>&1 & echo $! > " + PID);
        assertThat(started.getExitCode()).as(started.getStderr()).isZero();
        try {
            await("the backup script").atMost(Duration.ofSeconds(30)).pollInterval(Duration.ofMillis(50))
                    .until(() -> "true".equals(value("SELECT (" + condition + ")::text FROM backup_state")));
        } finally {
            postgres.execInContainer("sh", "-c", "kill $(cat " + PID + ")");
        }
        return postgres.execInContainer("cat", OUTPUT).getStdout();
    }

    private static void execute(String sql) throws Exception {
        try (Connection c = connect(); Statement st = c.createStatement()) {
            st.execute(sql);
        }
    }

    private static String value(String sql) throws Exception {
        try (Connection c = connect(); Statement st = c.createStatement(); ResultSet rs = st.executeQuery(sql)) {
            return rs.next() ? rs.getString(1) : null;
        }
    }

    private static Connection connect() throws Exception {
        return DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
    }
}
