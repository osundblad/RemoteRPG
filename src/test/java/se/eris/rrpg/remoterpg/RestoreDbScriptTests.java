package se.eris.rrpg.remoterpg;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.testcontainers.containers.Container.ExecResult;
import org.testcontainers.images.builder.Transferable;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.MountableFile;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * backup/restore-db.sh, which restore.sh runs next to the database (docs/production.md, "Restoring a backup"), in the
 * Postgres image of the backup service: a backup is restored beside the live database and swapped in by renaming, the
 * replaced database is kept to swap back, and the app's migrations then bring an older backup up to date.
 */
@Tag(TestTags.DOCKER)
@Tag(TestTags.SLOW)
class RestoreDbScriptTests {

    private static final String SCRIPT = "/restore-db.sh";
    private static final String BACKUP = "/backups/local/remoterpg-2026-11-20-0400.dump";
    private static final String VERSION =
            "SELECT version FROM flyway_schema_history WHERE success ORDER BY installed_rank DESC LIMIT 1";

    /** What an older backup is at; the latest has a migration of the tests' own after the app's. */
    private static final String BASELINE = "144";

    static PostgreSQLContainer postgres;

    @BeforeAll
    static void start() throws SQLException {
        // The backup service's image (docker-compose.yaml), with its settings: the live database is PGDATABASE
        postgres = SharedPostgres.onThisMachineOnly()
                .withDatabaseName("remoterpg")
                .withEnv("PGDATABASE", "remoterpg")
                .withEnv("PGUSER", "test")
                .withCopyFileToContainer(MountableFile.forHostPath("backup/restore-db.sh"), SCRIPT);
        postgres.start();
        // The databases the tests start from, migrated once; as templates they are neither listed nor dropped
        for (String version : List.of(BASELINE, "latest")) {
            execute("postgres", "CREATE DATABASE " + template(version));
            migrate(template(version), version);
            execute("postgres", "ALTER DATABASE " + template(version) + " IS_TEMPLATE true");
        }
    }

    @AfterAll
    static void stop() {
        postgres.stop();
    }

    @BeforeEach
    void emptyServer() throws Exception {
        for (String database : databases()) {
            execute("postgres", "DROP DATABASE \"" + database + "\" WITH (FORCE)");
        }
        // As a restore cut short leaves it, so that one test's failure does not carry over into the next
        execute("postgres", "DROP ROLE IF EXISTS remoterpg_restorer", "CREATE DATABASE remoterpg");
        inContainer("sh", "-c", "rm -rf /backups && mkdir -p /backups/local /backups/google-drive");
    }

    @Test
    void restoresAnOlderBackupBesideTheLiveDatabaseAndSwapsItIn() throws Exception {
        liveWithAnOlderBackup();
        String latest = value("remoterpg", VERSION);

        ExecResult found = script("find", "newest");
        assertThat(found.getExitCode()).isZero();
        assertThat(found.getStdout().strip()).isEqualTo(BACKUP);

        assertThat(script("load", BACKUP).getExitCode()).isZero();
        assertThat(users("remoterpg_restore")).containsExactly("Ann");
        assertThat(users("remoterpg")).containsExactlyInAnyOrder("Ann", "Bob");

        ExecResult check = script("check", "remoterpg_restore");
        assertThat(check.getExitCode()).isZero();
        assertThat(check.getStdout())
                .contains("remoterpg_restore (schema version 144, campaigns: 1, users: 1)")
                .contains("remoterpg (schema version " + latest + ", campaigns: 1, users: 2)")
                .contains("migrates it from schema version 144 to " + latest);

        ExecResult swap;
        // A connection to the live database (the app's, or a database tool's) does not hold the swap up
        try (Connection open = connect("remoterpg")) {
            assertThat(open.isValid(5)).isTrue();
            swap = script("swap", "remoterpg_restore");
        }
        assertThat(swap.getExitCode()).as(swap.getStderr()).isZero();
        String kept = swap.getStdout().strip();
        assertThat(kept).matches("remoterpg_before_\\d{8}_\\d{6}");
        assertThat(databases()).containsExactlyInAnyOrder("remoterpg", kept);
        assertThat(users("remoterpg")).containsExactly("Ann");
        assertThat(users(kept)).containsExactlyInAnyOrder("Ann", "Bob");

        // The restored database says where the backups go and how the last one went as the live one did, not that
        // the backup it came from was still being made
        assertThat(value("remoterpg", "SELECT destination || ' ' || last_succeeded || ' ' || last_file FROM backup_state"))
                .isEqualTo("LOCAL true remoterpg-2026-11-21-0400.dump");

        // As the app does when it starts again
        migrate("remoterpg", "latest");
        assertThat(value("remoterpg", VERSION)).isEqualTo(latest);
    }

    @Test
    void putsBackTheDatabaseARestoreReplaced() throws Exception {
        liveWithAnOlderBackup();
        script("load", BACKUP);
        String kept = script("swap", "remoterpg_restore").getStdout().strip();
        migrate("remoterpg", "latest");

        ExecResult back = script("swap", kept);

        assertThat(back.getExitCode()).as(back.getStderr()).isZero();
        String keptNow = back.getStdout().strip();
        assertThat(keptNow).startsWith("remoterpg_before_").isNotEqualTo(kept);
        assertThat(databases()).containsExactlyInAnyOrder("remoterpg", keptNow);
        assertThat(users("remoterpg")).containsExactlyInAnyOrder("Ann", "Bob");
        assertThat(users(keptNow)).containsExactly("Ann");
    }

    @Test
    void refusesADatabaseFromANewerRemoteRpg() throws Exception {
        migrated("remoterpg", BASELINE);
        migrated("remoterpg_restore", "latest");

        ExecResult check = script("check", "remoterpg_restore");
        ExecResult swap = script("swap", "remoterpg_restore");

        assertThat(check.getExitCode()).isNotZero();
        assertThat(check.getStderr()).contains("is from a newer RemoteRPG");
        assertThat(swap.getExitCode()).isNotZero();
        assertThat(databases()).containsExactlyInAnyOrder("remoterpg", "remoterpg_restore");
        assertThat(value("remoterpg", VERSION)).isEqualTo(BASELINE);
    }

    /** The app has no migrations for it any more (BaselinedHistory); over an empty database as over one in use. */
    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void refusesADatabaseFromBeforeTheBaseline(boolean emptyServer) throws Exception {
        if (!emptyServer) {
            migrated("remoterpg", BASELINE);
        }
        migrated("remoterpg_restore", BASELINE);
        execute("remoterpg_restore", "UPDATE flyway_schema_history SET version = '143'");

        for (String command : List.of("check", "swap")) {
            ExecResult refused = script(command, "remoterpg_restore");

            assertThat(refused.getExitCode()).as(command).isNotZero();
            assertThat(refused.getStderr()).contains("is too old for this RemoteRPG (schema version 143,",
                    "A database from before the baseline");
        }
        assertThat(databases()).containsExactlyInAnyOrder("remoterpg", "remoterpg_restore");
    }

    /** As long as the version from before the baseline runs, which has the migrations. */
    @Test
    void aDatabaseFromBeforeTheBaselineIsRestoredOverAnother() throws Exception {
        migrated("remoterpg", BASELINE);
        execute("remoterpg", "UPDATE flyway_schema_history SET version = '143'");
        migrated("remoterpg_restore", BASELINE);
        execute("remoterpg_restore", "UPDATE flyway_schema_history SET version = '142'");

        ExecResult swap = script("swap", "remoterpg_restore");

        assertThat(swap.getExitCode()).as(swap.getStderr()).isZero();
        assertThat(value("remoterpg", VERSION)).isEqualTo("142");
    }

    @Test
    void aBackupThatDoesNotRestoreChangesNothing() throws Exception {
        migrated("remoterpg", "latest");
        execute("remoterpg", insertUser("Ann"));
        inContainer("pg_dump", "-Fc", "-f", "/tmp/whole.dump");
        inContainer("sh", "-c", "head -c $(($(stat -c %s /tmp/whole.dump) / 2)) /tmp/whole.dump > " + BACKUP);

        ExecResult load = script("load", BACKUP);

        assertThat(load.getExitCode()).isNotZero();
        assertThat(load.getStderr()).contains("could not be restored, so nothing changed");
        assertThat(databases()).containsExactly("remoterpg");
        assertThat(users("remoterpg")).containsExactly("Ann");
    }

    @Test
    void theRestoredTablesAreTheAppsOwn_andTheRoleThatMadeThemIsGone() throws Exception {
        backupWith();

        assertThat(script("load", BACKUP).getExitCode()).isZero();

        assertThat(values("remoterpg_restore", "SELECT DISTINCT tableowner FROM pg_tables WHERE schemaname = 'public'"))
                .containsExactly(postgres.getUsername());
        assertThat(users("remoterpg_restore")).containsExactly("Ann");
        assertThat(roles()).isEmpty();
    }

    /** The database works it out again: a backup does not hold it. */
    @Test
    void aTableCountsAsMuchOnceRestored() throws Exception {
        String size = "SELECT size_once_read FROM generator_table";
        String project = "00000000-0000-0000-0000-000000000001";
        backupWith("INSERT INTO generator_project (id, owner, owner_name, name, created_at, updated_at) VALUES"
                        + " ('" + project + "', 'local', 'GM', 'Loot', now(), now())",
                "INSERT INTO generator_table (id, project_id, name, content, updated_at) VALUES (gen_random_uuid(), '"
                        + project + "', 'gems', '{\"entries\":[{},{},{}]}', now())");

        ExecResult load = script("load", BACKUP);

        assertThat(load.getExitCode()).as(load.getStderr()).isZero();
        // 22 bytes of text, four objects and two quotes, by twelve
        assertThat(value("remoterpg_restore", size)).isEqualTo("63");
    }

    /** The extra SQL goes into the backup, which then holds more than RemoteRPG's tables. */
    @ParameterizedTest
    @ValueSource(strings = {
            "CREATE FUNCTION extra() RETURNS int LANGUAGE sql AS 'SELECT 1'",
            "CREATE VIEW extra AS SELECT 1 AS one",
            "CREATE MATERIALIZED VIEW extra AS SELECT 1 AS one",
            "CREATE RULE extra AS ON INSERT TO app_user DO ALSO SELECT 1",
            "CREATE DOMAIN extra AS int CHECK (VALUE > 0)",
            "CREATE DOMAIN extra AS int[]",
            "CREATE DOMAIN extra AS text[] DEFAULT ARRAY[current_setting('port')]",
            "CREATE TYPE extra AS ENUM ('one')",
            "CREATE COLLATION extra FROM \"C\"",
            "CREATE TABLE \"Extra\" (one int)",
            "CREATE TABLE extra () INHERITS (app_user)",
            "ALTER TABLE backup_state ADD COLUMN \"-extra one\" int",
            "ALTER TABLE app_user ADD CONSTRAINT \"extra one\" UNIQUE (email, status)",
            "CREATE CONVERSION extra FOR 'LATIN1' TO 'UTF8' FROM iso8859_1_to_utf8",
            "CREATE TEXT SEARCH CONFIGURATION extra (COPY = simple)",
            "CREATE TEXT SEARCH DICTIONARY extra (TEMPLATE = simple)",
            "SELECT lo_from_bytea(4711, 'extra')",
            "CREATE TABLE extra (one text DEFAULT current_setting('port'))",
            "CREATE TABLE extra (one text CHECK (current_setting(one) <> ''))",
            "CREATE INDEX extra ON app_user (md5(display_name))",
            "CREATE POLICY extra ON app_user USING (true)",
            "CREATE STATISTICS extra ON status, email FROM app_user"})
    void aBackupWithMoreThanTablesIsRefused(String extra) throws Exception {
        backupWith(extra);

        ExecResult load = script("load", BACKUP);

        assertThat(load.getExitCode()).isNotZero();
        assertThat(load.getStderr()).contains("holds what no RemoteRPG backup has");
        assertThat(databases()).containsExactly("remoterpg");
        assertThat(roles()).isEmpty();
    }

    /** What needs more rights than making tables: it fails as it is restored, and nothing of it stays. */
    @ParameterizedTest
    @ValueSource(strings = {
            "CREATE EXTENSION file_fdw",
            "CREATE SCHEMA extra",
            "CREATE FUNCTION extra() RETURNS event_trigger LANGUAGE plpgsql AS 'BEGIN END';"
                    + " CREATE EVENT TRIGGER extra ON ddl_command_end EXECUTE FUNCTION extra()"})
    void aBackupIsRestoredWithoutTheRightsOfTheApp(String extra) throws Exception {
        backupWith(extra);

        ExecResult load = script("load", BACKUP);

        assertThat(load.getExitCode()).isNotZero();
        assertThat(load.getStderr()).contains("permission denied", "could not be restored, so nothing changed");
        assertThat(databases()).containsExactly("remoterpg");
        assertThat(roles()).isEmpty();
    }

    @Test
    void whatABackupSaysIsPrintedAsPlainText() throws Exception {
        backupWith("INSERT INTO flyway_schema_history (installed_rank, version, description, type, script, installed_by,"
                + " execution_time, success) VALUES (99999, E'\\033]0;title\\0071', 'x', 'SQL', 'x', 'x', 1, true)");
        assertThat(script("load", BACKUP).getExitCode()).isZero();

        ExecResult check = script("check", "remoterpg_restore");

        assertThat(check.getExitCode()).isNotZero();
        assertThat(check.getStderr()).contains("schema version no RemoteRPG has");
        assertThat(check.getStdout() + check.getStderr()).matches("[ -~\\n]*");

        backupWith("CREATE TABLE \"extra\033[2J\" (one xml)", "CREATE SCHEMA \"extra\033[2J\"");

        ExecResult load = script("load", BACKUP);

        assertThat(load.getExitCode()).isNotZero();
        assertThat(load.getStderr()).contains("extra[2J").matches("[ -~\\n]*");
    }

    @ParameterizedTest
    @ValueSource(strings = {"99999999999999999999999", "9999.1"})
    void aSchemaVersionNoRemoteRpgHasIsRefused(String version) throws Exception {
        backupWith("INSERT INTO flyway_schema_history (installed_rank, version, description, type, script, installed_by,"
                + " execution_time, success) VALUES (99999, '" + version + "', 'x', 'SQL', 'x', 'x', 1, true)");
        assertThat(script("load", BACKUP).getExitCode()).isZero();

        ExecResult swap = script("swap", "remoterpg_restore");

        assertThat(swap.getExitCode()).isNotZero();
        assertThat(databases()).containsExactlyInAnyOrder("remoterpg", "remoterpg_restore");
    }

    /** Only the live database's columns with plain names are copied, where the kept database has them too. */
    @Test
    void howTheBackupsWentIsCarriedOverByPlainNames() throws Exception {
        String live = "UPDATE backup_state SET destination = 'LOCAL'";
        backupWith();
        execute("remoterpg", live, "ALTER TABLE backup_state ADD COLUMN \"-extra one\" int, ADD COLUMN extra int");
        assertThat(script("load", BACKUP).getExitCode()).isZero();

        ExecResult swap = script("swap", "remoterpg_restore");

        assertThat(swap.getExitCode()).as(swap.getStderr()).isZero();
        assertThat(value("remoterpg", "SELECT destination FROM backup_state")).isEqualTo("LOCAL");
    }

    /** A dropped column is no column, though the catalog of a kept database still knows it. */
    @Test
    void aKeptDatabaseWithADroppedColumnIsPutBack() throws Exception {
        migrated("remoterpg", "latest");
        migrated("remoterpg_before_20261120_120000", "latest");
        execute("remoterpg_before_20261120_120000", "ALTER TABLE app_user ADD COLUMN extra int",
                "ALTER TABLE app_user DROP COLUMN extra");

        ExecResult swap = script("swap", "remoterpg_before_20261120_120000");

        assertThat(swap.getExitCode()).as(swap.getStderr()).isZero();
    }

    @Test
    void everybodySignsInAgainAfterARestore() throws Exception {
        backupWith("INSERT INTO spring_session VALUES ('one', 'one', 0, 0, 1, 0, 'Ann')",
                "INSERT INTO spring_session_attributes VALUES ('one', 'name', 'value')");
        execute("remoterpg", "INSERT INTO spring_session VALUES ('two', 'two', 0, 0, 1, 0, 'Ann')");
        assertThat(script("load", BACKUP).getExitCode()).isZero();

        ExecResult swap = script("swap", "remoterpg_restore");

        assertThat(swap.getExitCode()).as(swap.getStderr()).isZero();
        assertThat(values("remoterpg", "SELECT primary_id FROM spring_session")).isEmpty();
        assertThat(values("remoterpg", "SELECT attribute_name FROM spring_session_attributes")).isEmpty();

        // The kept database, put back, asks for the same
        assertThat(script("swap", swap.getStdout().strip()).getExitCode()).isZero();
        assertThat(values("remoterpg", "SELECT primary_id FROM spring_session")).isEmpty();
    }

    /** A swap stopped between shutting the databases and renaming them leaves them refusing connections. */
    @Test
    void aDatabaseLeftShutByASwapCutShort_isOpenedAgain_andReadAsItIs() throws Exception {
        liveWithAnOlderBackup();
        execute("postgres", "ALTER DATABASE remoterpg WITH ALLOW_CONNECTIONS false");

        ExecResult load = script("load", BACKUP);
        assertThat(load.getExitCode()).isZero();
        assertThat(load.getStderr()).contains("Opening again what a restore cut short left refusing connections: remoterpg");
        try (Connection live = connect("remoterpg")) {
            assertThat(live.isValid(5)).as("opened again by load").isTrue();
        }

        // As restore.sh puts a database back: check, then swap, with no new backup loaded
        execute("postgres", "ALTER DATABASE remoterpg WITH ALLOW_CONNECTIONS false",
                "ALTER DATABASE remoterpg_restore WITH ALLOW_CONNECTIONS false");
        ExecResult check = script("check", "remoterpg_restore");
        assertThat(check.getExitCode()).as(check.getStderr()).isZero();
        assertThat(check.getStdout()).contains("remoterpg (schema version", "campaigns: 1, users: 2)");

        execute("postgres", "ALTER DATABASE remoterpg WITH ALLOW_CONNECTIONS false",
                "ALTER DATABASE remoterpg_restore WITH ALLOW_CONNECTIONS false");
        ExecResult swap = script("swap", "remoterpg_restore");
        assertThat(swap.getExitCode()).as(swap.getStderr()).isZero();
        assertThat(users("remoterpg")).containsExactly("Ann");
        assertThat(users(swap.getStdout().strip())).containsExactlyInAnyOrder("Ann", "Bob");
    }

    /** psql failing for one query (a connection lost just then) stops the swap rather than reading as no table. */
    @ParameterizedTest
    @ValueSource(strings = {"to_regclass('public.spring_session_attributes')", "to_regclass('public.backup_state')",
            "from pg_roles"})
    void aQueryThatFails_stopsTheSwap_andTheLiveDatabaseStaysAsItWas(String failing) throws Exception {
        liveWithAnOlderBackup();
        assertThat(script("load", BACKUP).getExitCode()).isZero();
        failing(failing, 1);

        ExecResult swap = postgres.execInContainer("sh", "-c", "PATH=/failing:$PATH PGHOST=$(hostname -i) PGPASSWORD="
                + postgres.getPassword() + " exec sh " + SCRIPT + " swap remoterpg_restore");
        inContainer("rm", "-rf", "/failing");

        assertThat(swap.getExitCode()).isNotZero();
        assertThat(swap.getStderr()).contains("connection lost");
        assertThat(databases()).containsExactlyInAnyOrder("remoterpg", "remoterpg_restore");
        assertThat(users("remoterpg")).containsExactlyInAnyOrder("Ann", "Bob");
    }

    /** Once the renames are made the swap has happened, whatever Postgres answers after: it names the kept database. */
    @Test
    void aQueryThatFailsAfterTheRenames_stillTellsOfTheSwap() throws Exception {
        liveWithAnOlderBackup();
        assertThat(script("load", BACKUP).getExitCode()).isZero();
        failing("datname = 'remoterpg_before_", 2);

        ExecResult swap = postgres.execInContainer("sh", "-c", "PATH=/failing:$PATH PGHOST=$(hostname -i) PGPASSWORD="
                + postgres.getPassword() + " exec sh " + SCRIPT + " swap remoterpg_restore");
        inContainer("rm", "-rf", "/failing");

        assertThat(swap.getExitCode()).as(swap.getStderr()).isZero();
        String kept = swap.getStdout().strip();
        assertThat(kept).matches("remoterpg_before_\\d{8}_\\d{6}");
        assertThat(users("remoterpg")).containsExactly("Ann");
        assertThat(users(kept)).containsExactlyInAnyOrder("Ann", "Bob");
    }

    /** The renames made, and only Postgres's answer lost: the swap went through, and says so. */
    @Test
    void aSwapWhoseAnswerIsLost_afterTheRenames_tellsOfTheSwap() throws Exception {
        liveWithAnOlderBackup();
        assertThat(script("load", BACKUP).getExitCode()).isZero();
        String real = postgres.execInContainer("sh", "-c", "command -v psql").getStdout().strip();
        postgres.copyFileToContainer(Transferable.of("""
                #!/bin/sh
                input=$(cat)
                printf '%%s\\n' "$input" | %s "$@" || exit
                case "$input" in *"rename to"*) echo "psql: connection lost" >&2; exit 2 ;; esac
                """.formatted(real).getBytes(StandardCharsets.UTF_8), 0755), "/failing/psql");

        ExecResult swap = postgres.execInContainer("sh", "-c", "PATH=/failing:$PATH PGHOST=$(hostname -i) PGPASSWORD="
                + postgres.getPassword() + " exec sh " + SCRIPT + " swap remoterpg_restore");
        inContainer("rm", "-rf", "/failing");

        assertThat(swap.getExitCode()).as(swap.getStderr()).isZero();
        assertThat(swap.getStderr()).contains("did not answer the end of the swap, but it went through");
        String kept = swap.getStdout().strip();
        assertThat(kept).matches("remoterpg_before_\\d{8}_\\d{6}");
        assertThat(users("remoterpg")).containsExactly("Ann");
        assertThat(users(kept)).containsExactlyInAnyOrder("Ann", "Bob");
    }

    /**
     * pg_restore reads what the backup holds: it runs as the image's postgres user, not root, with nothing of the
     * script's environment but what it needs, so a fault in it cannot read the superuser's password.
     */
    @Test
    void pgRestoreRunsAsAnotherUser_withoutTheSuperusersPassword() throws Exception {
        backupWith();
        String real = postgres.execInContainer("sh", "-c", "command -v pg_restore").getStdout().strip();
        String realEnv = postgres.execInContainer("sh", "-c", "command -v env").getStdout().strip();
        inContainer("sh", "-c", "mkdir -p /failing && rm -f /tmp/pg_restore.seen /tmp/env.args");
        postgres.copyFileToContainer(Transferable.of("""
                #!/bin/sh
                { id -u; env; } > /tmp/pg_restore.seen
                exec %s "$@"
                """.formatted(real).getBytes(StandardCharsets.UTF_8), 0755), "/failing/pg_restore");
        // What env is started with: a password among its arguments shows to anybody on the host while it runs
        postgres.copyFileToContainer(Transferable.of("""
                #!/bin/sh
                echo "$@" >> /tmp/env.args
                exec %s "$@"
                """.formatted(realEnv).getBytes(StandardCharsets.UTF_8), 0755), "/failing/env");

        ExecResult load = postgres.execInContainer("sh", "-c", "PATH=/failing:$PATH PGHOST=$(hostname -i) PGPASSWORD="
                + postgres.getPassword() + " exec sh " + SCRIPT + " load " + BACKUP);
        String seen = postgres.execInContainer("cat", "/tmp/pg_restore.seen").getStdout();
        String envArgs = postgres.execInContainer("sh", "-c", "cat /tmp/env.args 2>/dev/null").getStdout();
        inContainer("rm", "-rf", "/failing", "/tmp/pg_restore.seen", "/tmp/env.args");

        assertThat(load.getExitCode()).as(load.getStderr()).isZero();
        assertThat(users("remoterpg_restore")).containsExactly("Ann");
        assertThat(seen.lines().findFirst()).hasValue("70");
        assertThat(seen).contains("PGUSER=remoterpg_restorer").doesNotContain(postgres.getPassword())
                .doesNotContain("POSTGRES_PASSWORD").doesNotContain("POSTGRES_USER");
        assertThat(envArgs).as("no password on a command line").doesNotContain("PGPASSWORD");
    }

    @Test
    void theRoleThatRestoresHasItsTemporaryFilesCapped() throws Exception {
        backupWith();
        // The script stopped right after the backup was restored, as one cut short is, so that the role is still there
        String script = Files.readString(Path.of("backup/restore-db.sh"));
        String cutShort = script.replaceFirst("(?m)^    echo \"reassign owned by .*$", "    exit 0");
        assertThat(cutShort).isNotEqualTo(script);
        postgres.copyFileToContainer(Transferable.of(cutShort.getBytes(StandardCharsets.UTF_8)), "/cut-short.sh");

        ExecResult load = postgres.execInContainer("sh", "-c", "PGHOST=$(hostname -i) PGPASSWORD="
                + postgres.getPassword() + " exec sh /cut-short.sh load " + BACKUP);

        assertThat(load.getExitCode()).as(load.getStderr()).isZero();
        assertThat(value("postgres", "SELECT array_to_string(rolconfig, ',') FROM pg_roles"
                + " WHERE rolname = 'remoterpg_restorer'")).isEqualTo("temp_file_limit=4GB");
    }

    /** Stopped after the backup was restored and before it was looked through. */
    @Test
    void aRestoreCutShortIsNotSwappedIn_andTheNextOneStartsAnew() throws Exception {
        backupWith();
        migrated("remoterpg_restore", "latest");
        execute("postgres", "CREATE ROLE remoterpg_restorer");
        execute("remoterpg_restore", "ALTER TABLE app_user OWNER TO remoterpg_restorer");

        ExecResult swap = script("swap", "remoterpg_restore");

        assertThat(swap.getExitCode()).isNotZero();
        assertThat(swap.getStderr()).contains("was cut short");
        assertThat(script("load", BACKUP).getExitCode()).isZero();
        assertThat(script("check", "remoterpg_restore").getExitCode()).isZero();
        assertThat(roles()).isEmpty();
    }

    @ParameterizedTest
    @ValueSource(strings = {"remoterpg", "postgres", "template1", "other", "remoterpg_before_X",
            "remoterpg_before_1;drop", "remoterpg_before_20990101_000000"})
    void swapsInOnlyARestoredOrAKeptDatabase(String database) throws Exception {
        ExecResult swap = script("swap", database);

        assertThat(swap.getExitCode()).isNotZero();
        assertThat(swap.getStderr()).containsAnyOf("Not a database to restore", "There is no database");
        assertThat(databases()).containsExactly("remoterpg");
    }

    @Test
    void refusesADatabaseWithoutRemoteRpgData() throws Exception {
        execute("postgres", "CREATE DATABASE remoterpg_restore");

        ExecResult check = script("check", "remoterpg_restore");

        assertThat(check.getExitCode()).isNotZero();
        assertThat(check.getStderr()).contains("holds no RemoteRPG data");
    }

    /** On a server whose app never started: the live database is empty, and is kept all the same. */
    @Test
    void restoresOverAnEmptyDatabase() throws Exception {
        migrated("remoterpg_restore", BASELINE);
        execute("remoterpg_restore", insertUser("Ann"));

        ExecResult check = script("check", "remoterpg_restore");
        ExecResult swap = script("swap", "remoterpg_restore");

        assertThat(check.getExitCode()).isZero();
        assertThat(check.getStdout()).contains("remoterpg (schema version none, campaigns: 0, users: 0)");
        assertThat(swap.getExitCode()).as(swap.getStderr()).isZero();
        assertThat(users("remoterpg")).containsExactly("Ann");
        assertThat(databases()).containsExactlyInAnyOrder("remoterpg", swap.getStdout().strip());
    }

    @Test
    void findsAndListsTheBackupsInBothFolders() throws Exception {
        inContainer("sh", "-c", "touch /backups/local/remoterpg-2026-11-19-0400.dump"
                + " /backups/google-drive/remoterpg-2026-11-20-0400.dump /backups/local/notes.txt");
        execute("postgres", "CREATE DATABASE remoterpg_before_20261120_120000");

        assertThat(found("newest")).isEqualTo("/backups/google-drive/remoterpg-2026-11-20-0400.dump");
        assertThat(found("remoterpg-2026-11-19-0400.dump")).isEqualTo("/backups/local/remoterpg-2026-11-19-0400.dump");
        assertThat(found("google-drive/remoterpg-2026-11-20-0400.dump"))
                .isEqualTo("/backups/google-drive/remoterpg-2026-11-20-0400.dump");
        for (String missing : List.of("local/remoterpg-2026-11-20-0400.dump", "remoterpg-2026-11-21-0400.dump",
                "local/../../etc/passwd", "/etc/passwd")) {
            assertThat(script("find", missing).getExitCode()).as(missing).isNotZero();
        }
        assertThat(script("list").getStdout())
                .containsSubsequence("remoterpg-2026-11-20-0400.dump  google-drive",
                        "remoterpg-2026-11-19-0400.dump  local", "remoterpg_before_20261120_120000")
                .doesNotContain("notes.txt");
    }

    @Test
    void findsAndListsOnlyBackupsNamedAsTheBackupServiceNamesThem() throws Exception {
        String odd = "remoterpg-9\033]0;title\007.dump";
        inContainer("touch", "/backups/google-drive/" + odd, "/backups/google-drive/remoterpg-9 9.dump",
                "/backups/google-drive/remoterpg-9999.dump",
                "/backups/local/remoterpg-2026-11-19-0400.dump");

        assertThat(found("newest")).isEqualTo("/backups/local/remoterpg-2026-11-19-0400.dump");
        assertThat(script("find", "google-drive/" + odd).getExitCode()).isNotZero();
        assertThat(script("list").getStdout()).contains("remoterpg-2026-11-19-0400.dump").doesNotContain("remoterpg-9");
    }

    /** More of them than fit in a pipe at once: the newest is found all the same. */
    @Test
    void findsTheNewestOfVeryManyBackups() throws Exception {
        inContainer("sh", "-c", "cd /backups/local && for y in $(seq 1000 4999); do"
                + " echo remoterpg-$y-01-01-0400.dump; done | xargs touch");

        assertThat(found("newest")).isEqualTo("/backups/local/remoterpg-4999-01-01-0400.dump");
    }

    @Test
    void findsNoNewestWithoutBackups() throws Exception {
        ExecResult find = script("find", "newest");

        assertThat(find.getExitCode()).isNotZero();
        assertThat(find.getStderr()).contains("There are no backups");
        assertThat(script("list").getStdout()).containsSubsequence("Backups", "none", "Databases", "none");
    }

    /** Live at the newest schema with Ann and Bob, and a backup from schema version 144, when only Ann was there. */
    private void liveWithAnOlderBackup() throws Exception {
        migrated("remoterpg", BASELINE);
        execute("remoterpg", insertUser("Ann"), "INSERT INTO game_session (id, name, join_code, created_at, rules) "
                        + "VALUES (gen_random_uuid(), 'Old campaign', 'OLDCODE1', now(), '{}')",
                // The backup container says a backup is under way while it makes it, so the backup holds that
                "UPDATE backup_state SET last_started_at = now(), last_finished_at = null, last_succeeded = null");
        inContainer("pg_dump", "-Fc", "-f", BACKUP);
        migrate("remoterpg", "latest");
        execute("remoterpg", insertUser("Bob"), "UPDATE backup_state SET destination = 'LOCAL',"
                + " last_succeeded = true, last_finished_at = now(), last_file = 'remoterpg-2026-11-21-0400.dump'");
    }

    /** A user, with the key of their display name (plain letters: lower case). */
    private static String insertUser(String name) {
        return "INSERT INTO app_user (id, email, status, created_at, last_signed_in_at, display_name,"
                + " display_name_key) VALUES (gen_random_uuid(), '" + name.toLowerCase() + "@example.com', 'APPROVED',"
                + " now(), now(), '" + name + "', '" + name.toLowerCase() + "')";
    }

    private static String found(String backup) throws Exception {
        ExecResult find = script("find", backup);
        assertThat(find.getExitCode()).as(find.getStderr()).isZero();
        return find.getStdout().strip();
    }

    /** Over the network with a password, as from the backup service's container. */
    private static ExecResult script(String... args) throws Exception {
        return postgres.execInContainer(Stream.concat(Stream.of("sh", "-c",
                "PGHOST=$(hostname -i) PGPASSWORD=" + postgres.getPassword() + " exec sh " + SCRIPT + " \"$@\"", "sh"),
                Stream.of(args)).toArray(String[]::new));
    }

    /** A backup of a database at the newest schema with Ann, changed by the statements before it is made. */
    private static void backupWith(String... statements) throws Exception {
        migrated("remoterpg", "latest");
        execute("remoterpg", insertUser("Ann"));
        execute("remoterpg", statements);
        inContainer("pg_dump", "-Fc", "-f", BACKUP);
        migrated("remoterpg", "latest");
    }

    /**
     * A psql first on the PATH (/failing, for the script to put there) that fails, as a lost connection does, for the
     * {@code nth} query holding the text and every one after it, and runs the others.
     */
    private static void failing(String text, int nth) throws Exception {
        String real = postgres.execInContainer("sh", "-c", "command -v psql").getStdout().strip();
        inContainer("sh", "-c", "mkdir -p /failing && rm -f /failing/count");
        postgres.copyFileToContainer(Transferable.of("""
                #!/bin/sh
                input=$(cat)
                case "$input" in *"%s"*)
                    echo x >> /failing/count
                    if [ "$(wc -l < /failing/count)" -ge %d ]; then echo "psql: connection lost" >&2; exit 2; fi ;;
                esac
                printf '%%s\\n' "$input" | exec %s "$@"
                """.formatted(text, nth, real).getBytes(StandardCharsets.UTF_8), 0755), "/failing/psql");
    }

    private static List<String> roles() throws SQLException {
        return values("postgres", "SELECT rolname FROM pg_roles WHERE rolname LIKE 'remoterpg%'");
    }

    private static void inContainer(String... command) throws Exception {
        ExecResult result = postgres.execInContainer(command);
        assertThat(result.getExitCode()).as(result.getStderr()).isZero();
    }

    /** The template of a database migrated from empty to the version. */
    private static String template(String version) {
        return "template_" + version;
    }

    /**
     * Makes the database anew as migrated from empty to the version, the baseline or the latest: a copy of the template migrated
     * once for the class, which is quicker than migrating each time.
     */
    private static void migrated(String database, String version) throws SQLException {
        execute("postgres", "DROP DATABASE IF EXISTS \"" + database + "\" WITH (FORCE)",
                "CREATE DATABASE \"" + database + "\" TEMPLATE " + template(version));
    }

    private static void migrate(String database, String target) {
        Flyway.configure()
                .dataSource(url(database), postgres.getUsername(), postgres.getPassword())
                .locations("classpath:db/migration", "classpath:later-migrations")
                .target(target)
                .load()
                .migrate();
    }

    /** The databases besides postgres and the templates. */
    private static List<String> databases() throws SQLException {
        return values("postgres", "SELECT datname FROM pg_database WHERE NOT datistemplate AND datname <> 'postgres'");
    }

    private static List<String> users(String database) throws SQLException {
        return values(database, "SELECT display_name FROM app_user");
    }

    private static String value(String database, String query) throws SQLException {
        List<String> values = values(database, query);
        assertThat(values).hasSize(1);
        return values.getFirst();
    }

    private static List<String> values(String database, String query) throws SQLException {
        try (Connection c = connect(database); Statement st = c.createStatement(); ResultSet rs = st.executeQuery(query)) {
            List<String> values = new ArrayList<>();
            while (rs.next()) {
                values.add(rs.getString(1));
            }
            return values;
        }
    }

    private static void execute(String database, String... statements) throws SQLException {
        try (Connection c = connect(database); Statement st = c.createStatement()) {
            for (String statement : statements) {
                st.execute(statement);
            }
        }
    }

    private static Connection connect(String database) throws SQLException {
        return DriverManager.getConnection(url(database), postgres.getUsername(), postgres.getPassword());
    }

    private static String url(String database) {
        return "jdbc:postgresql://" + postgres.getHost() + ":" + postgres.getMappedPort(5432) + "/" + database;
    }
}
