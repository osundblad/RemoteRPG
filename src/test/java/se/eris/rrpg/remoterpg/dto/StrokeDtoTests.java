package se.eris.rrpg.remoterpg.dto;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** A stroke's points are sent as the same JSON as before; {@link PointsTests} reads them as stored. */
class StrokeDtoTests {

    @Test
    void isSentAsAnArrayOfNumbers_andComparedByWhatIsInIt() throws Exception {
        UUID id = UUID.randomUUID();
        StrokeDto stroke = new StrokeDto(id, "#000000", 2, new double[]{1, 2, 3.5, 4}, false, null);

        assertThat(new ObjectMapper().writeValueAsString(stroke)).contains("\"points\":[1.0,2.0,3.5,4.0]");
        assertThat(stroke).isEqualTo(new StrokeDto(id, "#000000", 2, new double[]{1, 2, 3.5, 4}, false, null))
                .hasSameHashCodeAs(new StrokeDto(id, "#000000", 2, new double[]{1, 2, 3.5, 4}, false, null))
                .isNotEqualTo(new StrokeDto(id, "#000000", 2, new double[]{1, 2}, false, null));
        assertThat(stroke.pointList()).containsExactly(1.0, 2.0, 3.5, 4.0);
    }
}
