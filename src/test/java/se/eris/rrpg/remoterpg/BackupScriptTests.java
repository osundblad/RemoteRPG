package se.eris.rrpg.remoterpg;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.Container.ExecResult;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.MountableFile;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.Statement;
import java.time.Duration;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

/**
 * backup/backup.sh as the backup service runs it (docker-compose.yaml), in the Postgres image of that service: how it
 * finds the state a backup cut short left behind when it starts, a backup asked for (the dump, what is written to
 * backup_state, and which older backups are kept), and a backup to Google Drive when no folder is set up for it.
 */
@Tag(TestTags.DOCKER)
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
     * A backup asked for is written to the local folder under its own name once it is finished, said in backup_state
     * with its size, and the older backups are pruned: the newest BACKUP_KEEP_DAILY (the new one among them) are kept,
     * and of the rest the newest of each of the last BACKUP_KEEP_WEEKLY ISO weeks (Monday to Sunday); a file named
     * otherwise is left alone.
     */
    @Test
    void aBackupAskedForIsWritten_andTheOlderOnesPruned() throws Exception {
        execute("UPDATE backup_state SET destination = 'LOCAL', requested_at = now() WHERE id = 1");
        // Ten ISO weeks of 2026 (the 2nd to the 11th), with backups on the Monday, the Thursday and late on the Sunday
        List<String> older = new ArrayList<>();
        LocalDate monday = LocalDate.of(2026, 1, 5);
        for (int week = 0; week < 10; week++) {
            older.add(dump(monday.plusWeeks(week), "0400"));
            older.add(dump(monday.plusWeeks(week).plusDays(3), "0400"));
            older.add(dump(monday.plusWeeks(week).plusDays(6), "2330"));
        }
        StringBuilder touch = new StringBuilder("cd /backups/local && touch remoterpg-notes.dump");
        older.forEach(name -> touch.append(' ').append(name));
        assertThat(postgres.execInContainer("sh", "-c", touch.toString()).getExitCode()).isZero();

        String run = runUntil("BACKUP_KEEP_DAILY=5 BACKUP_KEEP_WEEKLY=3", "last_finished_at IS NOT NULL");

        assertThat(run).contains("Backing up (asked for) to LOCAL");
        assertThat(value("SELECT last_succeeded::text FROM backup_state")).as(run).isEqualTo("true");
        assertThat(value("SELECT last_message FROM backup_state")).isNull();
        assertThat(value("SELECT last_destination FROM backup_state")).isEqualTo("LOCAL");
        String file = value("SELECT last_file FROM backup_state");
        assertThat(file).matches("remoterpg-\\d{4}-\\d{2}-\\d{2}-\\d{4}\\.dump");
        String size = postgres.execInContainer("stat", "-c", "%s", "/backups/local/" + file).getStdout().strip();
        assertThat(value("SELECT last_size::text FROM backup_state")).isEqualTo(size);
        ExecResult contents = postgres.execInContainer("pg_restore", "-l", "/backups/local/" + file);
        assertThat(contents.getExitCode()).as(contents.getStderr()).isZero();
        assertThat(contents.getStdout()).contains("TABLE public backup_state");

        // The new one and the four newest before it; then of week 10 its Thursday (its Sunday is among the newest),
        // of week 9 its Sunday (1 March, of that week rather than the next) and of week 8 its Sunday. No half-written
        // file is left.
        assertThat(files("/backups/local")).containsExactlyInAnyOrder(file, "remoterpg-notes.dump",
                "remoterpg-2026-03-15-2330.dump", "remoterpg-2026-03-12-0400.dump", "remoterpg-2026-03-09-0400.dump",
                "remoterpg-2026-03-08-2330.dump",
                "remoterpg-2026-03-05-0400.dump",
                "remoterpg-2026-03-01-2330.dump",
                "remoterpg-2026-02-22-2330.dump");
    }

    /** The browsers' sessions let someone in, and a restore ends them all: a backup has their tables, but no rows. */
    @Test
    void aBackupHoldsNoSignIns() throws Exception {
        execute("INSERT INTO spring_session (primary_id, session_id, creation_time, last_access_time,"
                + " max_inactive_interval, expiry_time) VALUES ('p1', 'an-id-that-lets-in', 0, 0, 60, 60000)");
        execute("INSERT INTO spring_session_attributes (session_primary_id, attribute_name, attribute_bytes)"
                + " VALUES ('p1', 'a-login', '')");
        try {
            execute("UPDATE backup_state SET destination = 'LOCAL', requested_at = now() WHERE id = 1");

            String run = runUntil("last_finished_at IS NOT NULL");

            assertThat(value("SELECT last_succeeded::text FROM backup_state")).as(run).isEqualTo("true");
            ExecResult sql = postgres.execInContainer("pg_restore", "-f", "-",
                    "/backups/local/" + value("SELECT last_file FROM backup_state"));
            assertThat(sql.getExitCode()).as(sql.getStderr()).isZero();
            assertThat(sql.getStdout()).contains("CREATE TABLE public.spring_session ",
                            "CREATE TABLE public.spring_session_attributes ", "COPY public.backup_state ")
                    .doesNotContain("an-id-that-lets-in", "COPY public.spring_session");
        } finally {
            execute("DELETE FROM spring_session");
        }
    }

    /** To Google Drive, the default destination, with no folder set up for it (no GOOGLE_DRIVE_SET): it fails. */
    @Test
    void aBackupToGoogleDriveWithoutItsFolderFails_sayingSo() throws Exception {
        execute("UPDATE backup_state SET requested_at = now() WHERE id = 1");

        String run = runUntil("last_finished_at IS NOT NULL");

        assertThat(run).contains("Google Drive: false");
        assertThat(value("SELECT last_succeeded::text FROM backup_state")).isEqualTo("false");
        assertThat(value("SELECT last_destination FROM backup_state")).isEqualTo("GOOGLE_DRIVE");
        assertThat(value("SELECT google_drive_available::text FROM backup_state")).isEqualTo("false");
        assertThat(value("SELECT last_message FROM backup_state"))
                .isEqualTo("No Google Drive folder is set up (BACKUP_GOOGLE_DRIVE_DIR); choose Local folder or set it");
        assertThat(value("SELECT last_file FROM backup_state")).isNull();
        assertThat(files("/backups/google-drive")).isEmpty();
        assertThat(files("/backups/local")).isEmpty();
    }

    private static String dump(LocalDate day, String time) {
        return "remoterpg-" + day + "-" + time + ".dump";
    }

    /** The names of the files in a folder of the container, those starting with a dot too. */
    private static List<String> files(String dir) throws Exception {
        ExecResult listed = postgres.execInContainer("ls", "-A", dir);
        assertThat(listed.getExitCode()).as(listed.getStderr()).isZero();
        return listed.getStdout().lines().filter(line -> !line.isBlank()).toList();
    }

    /**
     * Starts the script, waits until backup_state meets the condition (the script has started up and looked whether a
     * backup is due: {@code seen_at IS NOT NULL}, say), and stops it. What it wrote to its standard output.
     */
    private static String runUntil(String condition) throws Exception {
        return runUntil("", condition);
    }

    /** As {@link #runUntil(String)}, with environment variables for the script ("NAME=value ...", or none). */
    private static String runUntil(String environment, String condition) throws Exception {
        ExecResult started = postgres.execInContainer("sh", "-c",
                environment + " nohup sh " + SCRIPT + " > " + OUTPUT + " 2>&1 & echo $! > " + PID);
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
