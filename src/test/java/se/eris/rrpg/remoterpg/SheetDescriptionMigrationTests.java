package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;
import se.eris.rrpg.remoterpg.domain.SheetData;
import se.eris.rrpg.remoterpg.domain.SkillValue;
import se.eris.rrpg.remoterpg.store.JsonColumn;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** A sheet's description moves from its own column into its JSON data, beside what is there, and the column goes. */
@Tag(TestTags.DOCKER)
class SheetDescriptionMigrationTests {

    @RegisterExtension
    static final MigrationDatabase db = new MigrationDatabase();

    private static final String SESSION = "00000000-0000-0000-0000-000000000001";

    @Test
    void theDescriptionMovesIntoTheData_keepingTheRestAndLeavingSheetsWithoutOneAsTheyWere() throws Exception {
        db.migrate("94");
        String skills = "[{\"name\": \"Smyga\", \"value\": 14, \"experience\": 0, \"heldExperience\": 0}]";
        db.execute("INSERT INTO game_session (id, name, join_code, created_at, rules) VALUES "
                + "('" + SESSION + "', 'Described', 'CODE0001', now(), '{}')");
        db.execute("INSERT INTO character_sheet (character_id, session_id, description, data) VALUES "
                + "('00000000-0000-0000-0000-0000000000a1', '" + SESSION + "', 'A *smelly* orc''s \"tale\"', null), "
                + "('00000000-0000-0000-0000-0000000000a2', '" + SESSION + "', 'Brave', '{\"fields\": {\"ras\": "
                + "\"Alv\"}, \"skills\": " + skills + "}'), "
                + "('00000000-0000-0000-0000-0000000000a3', '" + SESSION + "', '', null), "
                + "('00000000-0000-0000-0000-0000000000a4', '" + SESSION + "', '', "
                + "'{\"fields\": {\"ras\": \"Dvärg\"}}')");

        db.migrate("95");

        Map<String, String> data = db.queryMap(
                "SELECT right(character_id::text, 2), data FROM character_sheet ORDER BY character_id");
        JsonColumn<SheetData> sheetData = JsonColumn.SHEET_DATA;
        assertThat(sheetData.read(data.get("a1")))
                .isEqualTo(new SheetData(null, null, null, "A *smelly* orc's \"tale\""));
        assertThat(sheetData.read(data.get("a2"))).isEqualTo(new SheetData(
                Map.of("ras", "Alv"), List.of(new SkillValue("Smyga", 14, 0, 0)), null, "Brave"));
        assertThat(data.get("a3")).isNull();
        assertThat(sheetData.read(data.get("a4")))
                .isEqualTo(new SheetData(Map.of("ras", "Dvärg"), null, null));
        assertThat(db.queryLong("SELECT count(*) FROM information_schema.columns "
                + "WHERE table_name = 'character_sheet' AND column_name = 'description'")).isZero();
    }
}
