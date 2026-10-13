package se.eris.rrpg.remoterpg.dto;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.WallKind;
import tools.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;

class AddWallCommandJsonTests {

    private final ObjectMapper json = new ObjectMapper();

    @Test
    void readsTheColourAndDoesWithoutIt() {
        assertThat(json.readValue("""
                {"x1": 0, "y1": 0, "x2": 70, "y2": 0, "kind": "DOOR", "color": "#6b4f2a"}""", AddWallCommand.class))
                .isEqualTo(new AddWallCommand(0, 0, 70, 0, WallKind.DOOR, "#6b4f2a"));
        assertThat(json.readValue("""
                {"x1": 0, "y1": 0, "x2": 70, "y2": 0, "kind": "WALL"}""", AddWallCommand.class).color()).isNull();
    }
}
