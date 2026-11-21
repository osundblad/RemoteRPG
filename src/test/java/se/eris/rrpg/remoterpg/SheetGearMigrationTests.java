package se.eris.rrpg.remoterpg;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import se.eris.rrpg.remoterpg.domain.GearEffects;
import se.eris.rrpg.remoterpg.domain.SheetData;
import se.eris.rrpg.remoterpg.domain.SheetDataConverter;
import se.eris.rrpg.remoterpg.domain.SheetGear;
import se.eris.rrpg.remoterpg.domain.SkillValue;
import se.eris.rrpg.remoterpg.domain.WeaponStats;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** A sheet's gear and weapons move from their own table into its JSON data, in order, and the table goes. */
class SheetGearMigrationTests {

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
    private static final UUID STAT = UUID.fromString("00000000-0000-0000-0000-0000000000f1");
    private static final UUID ARMOR_ID = UUID.fromString("00000000-0000-0000-0000-0000000000b1");
    private static final UUID SWORD_ID = UUID.fromString("00000000-0000-0000-0000-0000000000b2");

    @Test
    void theGearMovesIntoTheData_inOrder_keepingTheRestAndLeavingSheetsWithoutGearAsTheyWere() throws Exception {
        flyway("93").migrate();
        String armor = "{\"armor\": [{\"location\": 3, \"ap\": 2}, {\"location\": 4, \"ap\": 2}], \"stats\": "
                + "[{\"statId\": \"" + STAT + "\", \"change\": -1}], \"skills\": [{\"name\": \"Smyga\", \"change\": -10}]}";
        String none = "{\"armor\": [], \"stats\": [], \"skills\": []}";
        String sword = "{\"damage\": \"1T8\", \"skill\": \"Svärd\", \"durabilityMax\": 12, \"durability\": 9}";
        String skills = "[{\"name\": \"Smyga\", \"value\": 14, \"experience\": 0, \"heldExperience\": 0}]";
        try (Connection c = DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(),
                postgres.getPassword()); Statement st = c.createStatement()) {
            st.execute("INSERT INTO game_session (id, name, join_code, created_at, rules) VALUES "
                    + "('" + SESSION + "', 'Gear', 'CODE0001', now(), '{}')");
            st.execute("INSERT INTO character_sheet (character_id, session_id, data) VALUES "
                    + "('00000000-0000-0000-0000-0000000000a1', '" + SESSION + "', null), "
                    + "('00000000-0000-0000-0000-0000000000a2', '" + SESSION + "', '{\"fields\": {\"ras\": \"Alv\"}, "
                    + "\"skills\": " + skills + "}'), "
                    + "('00000000-0000-0000-0000-0000000000a3', '" + SESSION + "', null), "
                    + "('00000000-0000-0000-0000-0000000000a4', '" + SESSION + "', '{\"fields\": {\"ras\": \"Dvärg\"}}')");
            // sheet a1: the sword after the armor; a2: the sword only, worn down; a3 and a4: none
            st.execute("INSERT INTO character_gear (character_id, sort_order, id, name, active, effects, weapon_stats)"
                    + " VALUES ('00000000-0000-0000-0000-0000000000a1', 1, '" + SWORD_ID + "', 'Svärd', false, '"
                    + none + "', '" + sword + "'), "
                    + "('00000000-0000-0000-0000-0000000000a1', 0, '" + ARMOR_ID + "', 'Ringbrynja', true, '"
                    + armor + "', null), "
                    + "('00000000-0000-0000-0000-0000000000a2', 0, '" + SWORD_ID + "', 'Svärd', true, '"
                    + none + "', '" + sword + "')");

            flyway("94").migrate();

            Map<String, String> data = new LinkedHashMap<>();
            try (ResultSet rs = st.executeQuery(
                    "SELECT right(character_id::text, 2), data FROM character_sheet ORDER BY character_id")) {
                while (rs.next()) {
                    data.put(rs.getString(1), rs.getString(2));
                }
            }
            SheetDataConverter converter = new SheetDataConverter();
            SheetGear ringbrynja = new SheetGear(ARMOR_ID, "Ringbrynja", true, new GearEffects(
                    List.of(new GearEffects.ArmorChange(3, 2), new GearEffects.ArmorChange(4, 2)),
                    List.of(new GearEffects.StatChange(STAT, -1)),
                    List.of(new GearEffects.SkillChange("Smyga", -10))), null);
            SheetGear svard = new SheetGear(SWORD_ID, "Svärd", false, GearEffects.NONE,
                    new WeaponStats("1T8", "Svärd", 12, 9));
            assertThat(converter.convertToEntityAttribute(data.get("a1")))
                    .isEqualTo(new SheetData(null, null, List.of(ringbrynja, svard)));
            assertThat(converter.convertToEntityAttribute(data.get("a2"))).isEqualTo(new SheetData(
                    Map.of("ras", "Alv"), List.of(new SkillValue("Smyga", 14, 0, 0)), List.of(svard.withActive(true))));
            assertThat(data.get("a3")).isNull();
            assertThat(converter.convertToEntityAttribute(data.get("a4")))
                    .isEqualTo(new SheetData(Map.of("ras", "Dvärg"), null, null));
            try (ResultSet rs = st.executeQuery("SELECT count(*) FROM information_schema.tables "
                    + "WHERE table_name = 'character_gear'")) {
                rs.next();
                assertThat(rs.getInt(1)).isZero();
            }
        }
    }
}
