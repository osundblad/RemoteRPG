package se.eris.rrpg.remoterpg.dto;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** What a browser tab still on the version before looks for in the fog and the light: there, and always empty. */
class FogForOlderTabsTests {

    private final ObjectMapper json = new ObjectMapper();

    @Test
    void theFogHoldsNoFieldOfVision() {
        JsonNode fog = json.readTree(json.writeValueAsString(
                new FogDto(0, 0, 14, 1, 1, "AQ==", "AQ==", null, List.of())));

        assertThat(fog.get("sight").asString()).isEmpty();
        assertThat(fog.has("litSight")).isFalse();
        assertThat(fog.get("visible").asString()).isEqualTo("AQ==");
    }

    @Test
    void aGlowHoldsNoPolygon() {
        JsonNode glow = json.readTree(json.writeValueAsString(
                new GlowDto(1, 2, 70, "#ffffff", 1, 0, 0, 14, 1, 1, "AQ==", null)));

        assertThat(glow.get("polygon").asString()).isEmpty();
        assertThat(glow.get("cells").asString()).isEqualTo("AQ==");
    }
}
