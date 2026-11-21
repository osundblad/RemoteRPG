package se.eris.rrpg.remoterpg;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import se.eris.rrpg.remoterpg.domain.SheetData;
import se.eris.rrpg.remoterpg.domain.SheetDataConverter;
import se.eris.rrpg.remoterpg.domain.SkillValue;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** A sheet's skills move from their own column into its JSON data, beside its field values, and the column goes. */
class SheetSkillsMigrationTests {

    static PostgreSQLContainer postgres;

    @BeforeAll
    static void start() {
        postgres = new PostgreSQLContainer(DockerImageName.parse("postgres:latest"));
        postgres.start();
    }

    @AfterAll
    static void stop() {
        postgres.stop();
    }

    private Flyway flyway(String target) {
        return Flyway.configure()
                .dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
                .target(target)
                .load();
    }

    @Test
    void theSkillsMoveIntoTheData_keepingTheFieldsAndLeavingSheetsWithoutSkillsAsTheyWere() throws Exception {
        flyway("92").migrate();
        String skills = "[{\"name\": \"Smyga\", \"value\": 14, \"experience\": 2, \"heldExperience\": 1}, "
                + "{\"name\": \"Lyssna\", \"value\": 13, \"experience\": 0, \"heldExperience\": 0}]";
        try (Connection c = DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(),
                postgres.getPassword()); Statement st = c.createStatement()) {
            st.execute("INSERT INTO game_session (id, name, join_code, created_at, rules) VALUES "
                    + "('00000000-0000-0000-0000-000000000001', 'Sheets', 'CODE0001', now(), '{}')");
            st.execute("INSERT INTO character_sheet (character_id, session_id, skills, data) VALUES "
                    + "('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000001', '"
                    + skills + "', null), "
                    + "('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000001', '"
                    + skills + "', '{\"fields\": {\"ras\": \"Alv\"}}'), "
                    + "('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-000000000001', '[]', null), "
                    + "('00000000-0000-0000-0000-0000000000a4', '00000000-0000-0000-0000-000000000001', '[]', "
                    + "'{\"fields\": {\"ras\": \"Dvärg\"}}')");

            flyway("93").migrate();

            Map<String, String> data = new LinkedHashMap<>();
            try (ResultSet rs = st.executeQuery(
                    "SELECT right(character_id::text, 2), data FROM character_sheet ORDER BY character_id")) {
                while (rs.next()) {
                    data.put(rs.getString(1), rs.getString(2));
                }
            }
            SheetDataConverter converter = new SheetDataConverter();
            List<SkillValue> expected = List.of(new SkillValue("Smyga", 14, 2, 1), new SkillValue("Lyssna", 13, 0, 0));
            assertThat(converter.convertToEntityAttribute(data.get("a1"))).isEqualTo(new SheetData(null, expected, null));
            assertThat(converter.convertToEntityAttribute(data.get("a2")))
                    .isEqualTo(new SheetData(Map.of("ras", "Alv"), expected, null));
            assertThat(data.get("a3")).isNull();
            assertThat(converter.convertToEntityAttribute(data.get("a4")))
                    .isEqualTo(new SheetData(Map.of("ras", "Dvärg"), null, null));
            try (ResultSet rs = st.executeQuery("SELECT count(*) FROM information_schema.columns "
                    + "WHERE table_name = 'character_sheet' AND column_name = 'skills'")) {
                rs.next();
                assertThat(rs.getInt(1)).isZero();
            }
        }
    }
}
