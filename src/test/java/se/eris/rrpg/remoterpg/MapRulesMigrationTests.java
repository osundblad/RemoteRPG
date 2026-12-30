package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;
import se.eris.rrpg.remoterpg.domain.MapRules;
import se.eris.rrpg.remoterpg.domain.PlacementArea;
import se.eris.rrpg.remoterpg.store.JsonColumn;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * A map's GM options become one JSON value (V107), as the campaign's did (V70): each map keeps its options, a placement
 * area whose four columns were not all set stays the default one, and the option columns are gone.
 */
@Tag(TestTags.DOCKER)
class MapRulesMigrationTests {

    @RegisterExtension
    static final MigrationDatabase db = new MigrationDatabase();

    @Test
    void eachMapKeepsItsOptions_asJsonTheAppReads_andTheirColumnsAreGone() throws Exception {
        db.migrate("106");
        db.execute("""
                INSERT INTO game_session (id, name, join_code, created_at, rules)
                VALUES ('00000000-0000-0000-0000-000000000001', 'Old', 'OLDCODE1', now(), '{}')
                """);
        // A map with every option changed, and one as made, with only what has no default.
        db.execute("""
                INSERT INTO game_map (id, session_id, name, sort_order, created_at, world_width, world_height,
                                      origin_x, origin_y, show_grid, image_scale, image_offset_x, image_offset_y,
                                      grid_opacity, grid_color, background_color, fog_enabled, auto_recalculate_fog,
                                      default_vision_radius, turns_enabled, turn, states_enabled, state_turns_gm_only,
                                      revealed, pc_area_x, pc_area_y, pc_area_width, pc_area_height,
                                      npc_area_x, npc_area_y, npc_area_width, npc_area_height,
                                      dark, ambient_light, ambient_sight, baked_lighting, hatching, hatching_color)
                VALUES ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-000000000001', 'Changed', 0,
                        now(), 2800, 1400, -70, 35, FALSE, 1.25, -35, 70, 0.8, '#ff8800', '#123abc', TRUE, TRUE, 9,
                        TRUE, 4, TRUE, FALSE, TRUE, 70, 140, 560, 210, 0, 0, 140, NULL,
                        TRUE, '#202020', 40, TRUE, TRUE, '#3a2f25'),
                       ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-000000000001', 'As made', 1,
                        now(), 2100, 1400, 0, 0, TRUE, 1, 0, 0, 0.5, '#ffffff', '#2b2d36', FALSE, FALSE, 6, FALSE, 1,
                        FALSE, TRUE, FALSE, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
                        FALSE, '#1c1e2c', 25, FALSE, FALSE, NULL)
                """);

        db.migrate("107");

        Map<String, String> rules = db.queryMap("SELECT name, rules FROM game_map");
        assertThat(JsonColumn.MAP_RULES.read(rules.get("Changed"))).isEqualTo(new MapRules(false, 1.25, -35, 70, 0.8,
                "#ff8800", "#123abc", true, true, 9, true, true, false, new PlacementArea(70, 140, 560, 210), null,
                null, true, "#202020", 40, true, true, "#3a2f25", null, null, null, null, null, null, null, null,
                null, null));
        assertThat(JsonColumn.MAP_RULES.read(rules.get("As made"))).isEqualTo(MapRules.DEFAULT);
        // What is not an option stays as it was.
        assertThat(db.queryMap("SELECT name, concat_ws(',', world_width, world_height, origin_x, origin_y, turn,"
                + " revealed, sort_order) FROM game_map"))
                .containsEntry("Changed", "2800,1400,-70,35,4,t,0")
                .containsEntry("As made", "2100,1400,0,0,1,f,1");
        assertThat(db.queryLong("""
                SELECT count(*) FROM information_schema.columns
                WHERE table_name = 'game_map' AND column_name IN ('show_grid', 'grid_color', 'fog_enabled',
                    'pc_area_x', 'object_area_height', 'dark', 'ambient_light', 'hatching', 'hatching_color')
                """)).isZero();
        assertThat(db.queryLong("""
                SELECT count(*) FROM information_schema.columns
                WHERE table_name = 'game_map' AND column_name = 'rules' AND is_nullable = 'NO' AND column_default IS NULL
                """)).isEqualTo(1);
    }
}
