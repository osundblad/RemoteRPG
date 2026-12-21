package se.eris.rrpg.remoterpg.dto;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class PlannedSessionDtoJsonTests {

    private final ObjectMapper json = new ObjectMapper();

    /** The browser reads {@code canceled} (frontend/src/app/core/models/schedule.ts), spelled as US English. */
    @Test
    void aCanceledSessionSaysSoUnderCanceled() {
        PlannedSessionDto session = new PlannedSessionDto(UUID.randomUUID(), Instant.parse("2026-12-16T18:00:00Z"), 180,
                "Europe/Stockholm", null, null, true, 1, Instant.parse("2026-12-10T12:00:00Z"), List.of(), false);

        JsonNode written = json.readTree(json.writeValueAsString(session));

        assertThat(written.get("canceled").asBoolean()).isTrue();
        assertThat(written.has("cancelled")).isFalse();
    }
}
