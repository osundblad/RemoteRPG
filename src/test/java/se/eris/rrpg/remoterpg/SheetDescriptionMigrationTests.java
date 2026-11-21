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

/** A sheet's description moves from its own column into its JSON data, beside what is there, and the column goes. */
class SheetDescriptionMigrationTests {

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

    private static final String SESSION = "00000000-0000-0000-0000-000000000001";

    @Test
    void theDescriptionMovesIntoTheData_keepingTheRestAndLeavingSheetsWithoutOneAsTheyWere() throws Exception {
        flyway("94").migrate();
        String skills = "[{\"name\": \"Smyga\", \"value\": 14, \"experience\": 0, \"heldExperience\": 0}]";
        try (Connection c = DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(),
                postgres.getPassword()); Statement st = c.createStatement()) {
            st.execute("INSERT INTO game_session (id, name, join_code, created_at, rules) VALUES "
                    + "('" + SESSION + "', 'Described', 'CODE0001', now(), '{}')");
            st.execute("INSERT INTO character_sheet (character_id, session_id, description, data) VALUES "
                    + "('00000000-0000-0000-0000-0000000000a1', '" + SESSION + "', 'A *smelly* orc''s \"tale\"', null), "
                    + "('00000000-0000-0000-0000-0000000000a2', '" + SESSION + "', 'Brave', '{\"fields\": {\"ras\": "
                    + "\"Alv\"}, \"skills\": " + skills + "}'), "
                    + "('00000000-0000-0000-0000-0000000000a3', '" + SESSION + "', '', null), "
                    + "('00000000-0000-0000-0000-0000000000a4', '" + SESSION + "', '', '{\"fields\": {\"ras\": \"Dvärg\"}}')");

            flyway("95").migrate();

            Map<String, String> data = new LinkedHashMap<>();
            try (ResultSet rs = st.executeQuery(
                    "SELECT right(character_id::text, 2), data FROM character_sheet ORDER BY character_id")) {
                while (rs.next()) {
                    data.put(rs.getString(1), rs.getString(2));
                }
            }
            SheetDataConverter converter = new SheetDataConverter();
            assertThat(converter.convertToEntityAttribute(data.get("a1")))
                    .isEqualTo(new SheetData(null, null, null, "A *smelly* orc's \"tale\""));
            assertThat(converter.convertToEntityAttribute(data.get("a2"))).isEqualTo(new SheetData(
                    Map.of("ras", "Alv"), List.of(new SkillValue("Smyga", 14, 0, 0)), null, "Brave"));
            assertThat(data.get("a3")).isNull();
            assertThat(converter.convertToEntityAttribute(data.get("a4")))
                    .isEqualTo(new SheetData(Map.of("ras", "Dvärg"), null, null));
            try (ResultSet rs = st.executeQuery("SELECT count(*) FROM information_schema.columns "
                    + "WHERE table_name = 'character_sheet' AND column_name = 'description'")) {
                rs.next();
                assertThat(rs.getInt(1)).isZero();
            }
        }
    }
}
