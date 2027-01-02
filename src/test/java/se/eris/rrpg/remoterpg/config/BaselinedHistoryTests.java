package se.eris.rrpg.remoterpg.config;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import se.eris.rrpg.remoterpg.MigrationDatabase;
import se.eris.rrpg.remoterpg.TestTags;
import se.eris.rrpg.remoterpg.dto.SamplePictureDto;
import se.eris.rrpg.remoterpg.service.SamplePictures;

import java.sql.SQLException;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** A new database starts from the baseline, and one from before it is taken over, or refused when it is too old. */
@Tag(TestTags.DOCKER)
class BaselinedHistoryTests {

    private static final String LATER = "classpath:later-migrations";

    @RegisterExtension
    static final MigrationDatabase databases = new MigrationDatabase();

    private final BaselinedHistory history = new BaselinedHistory();
    private MigrationDatabase db;

    @BeforeEach
    void newDatabase() {
        db = databases.newDatabase();
    }

    @Test
    void aNewDatabaseIsMadeByTheBaseline() throws Exception {
        history.migrate(db.flyway("144"));

        assertThat(lines()).containsExactly("144 SQL V144__baseline.sql");
        assertThat(db.queryLong("SELECT count(*) FROM backup_state")).isOne();
        assertThat(db.queryLong("SELECT count(*) FROM server_limits")).isOne();
    }

    @Test
    void aNewDatabaseHasSomeLabels_onEverySample() throws Exception {
        history.migrate(db.flyway("144"));

        assertThat(db.query("SELECT name FROM library_label ORDER BY name", rs -> rs.getString(1)))
                .containsExactly("animal", "dog", "goblin", "hero", "horse", "map", "spirit", "undead");
        assertThat(db.query("SELECT s.sample_key FROM sample_picture_label s JOIN library_label l"
                + " ON l.id = s.label_id WHERE l.name = 'undead' ORDER BY 1", rs -> rs.getString(1)))
                .containsExactly("ghoul", "skeleton", "zombie");
        // The keys are those of the samples the app has: a misspelled one would label nothing
        List<String> samples = new SamplePictures(null).list().stream().map(SamplePictureDto::key).toList();
        assertThat(db.query("SELECT DISTINCT sample_key FROM sample_picture_label", rs -> rs.getString(1)))
                .containsExactlyInAnyOrderElementsOf(samples);
    }

    @Test
    void aDatabaseThatRanTheOldMigrations_isTakenOverOnce_andKeepsItsData() throws Exception {
        ranTheOldMigrations();
        db.execute("DELETE FROM library_label WHERE name <> 'goblin'");

        history.migrate(db.flyway("144"));

        assertThat(lines()).containsExactly("144 BASELINE << Flyway Baseline >>");
        assertThat(db.query("SELECT name FROM library_label", rs -> rs.getString(1))).containsExactly("goblin");
        String installed = installedOn();

        history.migrate(db.flyway("144"));

        assertThat(installedOn()).as("left as it is from then on").isEqualTo(installed);
    }

    @Test
    void laterMigrationsRun_onANewDatabaseAndOnOneTakenOver() throws Exception {
        history.migrate(db.flyway("latest", LATER));

        assertThat(lines()).first().isEqualTo("144 SQL V144__baseline.sql");
        assertThat(lines()).last().isEqualTo("9998 SQL V9998__later.sql");

        db = databases.newDatabase();
        ranTheOldMigrations();
        history.migrate(db.flyway("latest", LATER));

        assertThat(lines()).first().isEqualTo("144 BASELINE << Flyway Baseline >>");
        assertThat(lines()).last().isEqualTo("9998 SQL V9998__later.sql");
    }

    /** What another history has: the last some migrations missing, one in the middle, one failed, another V144, more. */
    @ParameterizedTest
    @CsvSource(delimiter = '|', textBlock = """
            DELETE FROM flyway_schema_history WHERE installed_rank > 85              | V85
            DELETE FROM flyway_schema_history WHERE version = '71'                   | V144
            UPDATE flyway_schema_history SET success = false WHERE version = '144'   | V144
            UPDATE flyway_schema_history SET checksum = 1 WHERE version = '144'      | V144
            UPDATE flyway_schema_history SET checksum = NULL WHERE version = '144'   | V144
            UPDATE flyway_schema_history SET version = '145' WHERE version = '144'   | V145
            UPDATE flyway_schema_history SET version = NULL WHERE version = '71'     | V144
            """)
    void anyOtherOldHistoryIsRefused_andLeftAsItIs(String change, String last) throws Exception {
        ranTheOldMigrations();
        db.execute(change);
        List<String> before = lines();
        Flyway flyway = db.flyway("144");

        assertThatThrownBy(() -> history.migrate(flyway))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("the last it ran is " + last + ")")
                .hasMessageContaining("Nothing was changed")
                .hasMessageContaining("A database from before the baseline");

        assertThat(lines()).isEqualTo(before);
    }

    @Test
    void aHistoryThatCannotBeReplaced_staysWhole() throws Exception {
        ranTheOldMigrations();
        List<String> before = lines();
        db.execute("ALTER TABLE flyway_schema_history ADD CHECK (type <> 'BASELINE')");
        Flyway flyway = db.flyway("144");

        assertThatThrownBy(() -> history.migrate(flyway)).isInstanceOf(IllegalStateException.class)
                .hasCauseInstanceOf(SQLException.class);

        assertThat(lines()).hasSize(144).isEqualTo(before);
    }

    /** The database at V144 with the history the migrations V1 to V144 left. */
    private void ranTheOldMigrations() throws SQLException {
        db.migrate("144");
        db.execute("DELETE FROM flyway_schema_history");
        db.execute("INSERT INTO flyway_schema_history (installed_rank, version, description, type, script, checksum,"
                + " installed_by, execution_time, success) SELECT n, n::text, 'old', 'SQL', 'V' || n || '__old.sql',"
                + " CASE n WHEN 144 THEN " + BaselinedHistory.LAST_CHECKSUM + " ELSE n END, 'x', 1, true"
                + " FROM generate_series(1, 144) n");
    }

    private List<String> lines() throws SQLException {
        return db.query("SELECT concat_ws(' ', version, type, script) FROM flyway_schema_history ORDER BY installed_rank",
                rs -> rs.getString(1));
    }

    private String installedOn() throws SQLException {
        return db.query("SELECT installed_on::text FROM flyway_schema_history", rs -> rs.getString(1)).getFirst();
    }
}
