package se.eris.rrpg.remoterpg.dto;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.fog.Segment;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** What the fog asks of a wall: whether it stops the PCs' sight, and its line. */
class WallDtoTests {

    @ParameterizedTest(name = "{0}, open {1}, revealed {2}: blocks {3}")
    @CsvSource({
            "WALL, false, false, true",
            "DOOR, false, false, true",
            "DOOR, true, false, false",
            "WINDOW, true, false, false",
            "SECRET_DOOR, true, false, true", // not found yet: a wall, however it was left
            "SECRET_DOOR, true, true, false",
            "SECRET_DOOR, false, true, true",
    })
    void stopsSightUnlessItIsAnOpenDoorOrWindow(WallKind kind, boolean open, boolean revealed, boolean blocks) {
        WallDto wall = new WallDto(UUID.randomUUID(), 0, 0, 70, 0, kind, open, revealed, null);
        assertThat(wall.blocksVision()).isEqualTo(blocks);
    }

    @Test
    void isALineAsLongAsItIs() {
        WallDto wall = new WallDto(UUID.randomUUID(), 10, 20, 40, 60, WallKind.WALL, false, false, null);
        assertThat(wall.segments().getFirst()).isEqualTo(new Segment(10, 20, 40, 60));
        assertThat(wall.length()).isEqualTo(50.0);
    }
}
