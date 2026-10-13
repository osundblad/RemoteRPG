package se.eris.rrpg.remoterpg.fog;

import org.junit.jupiter.api.Test;

import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class SeenWallsTests {

    private final UUID wall = UUID.randomUUID();

    @Test
    void theExtentRunsFromTheFirstToTheLastSeenPiece() {
        SeenWalls seen = SeenWalls.none();
        // A 700 px wall is 20 pieces of 35 px. 100..150 px touches pieces 2..4, 400..410 px piece 11.
        seen.mark(wall, 700, 100 / 700.0, 150 / 700.0);
        seen.mark(wall, 700, 400 / 700.0, 410 / 700.0);

        assertThat(seen.extent(wall, 700)).containsExactly(70 / 700.0, 420 / 700.0);
        assertThat(seen.extent(UUID.randomUUID(), 700)).isNull();
    }

    @Test
    void theLastPieceOfAWallMayBeShorter() {
        SeenWalls seen = SeenWalls.none();
        seen.mark(wall, 100, 0.95, 1);

        assertThat(seen.extent(wall, 100)).containsExactly(0.7, 1.0);
    }

    @Test
    void survivesStorageAndForgetsDeletedWalls() {
        SeenWalls seen = SeenWalls.none();
        UUID other = UUID.randomUUID();
        seen.mark(wall, 7000, 0.5, 0.6);
        seen.mark(other, 70, 0, 1);

        SeenWalls loaded = SeenWalls.fromBytes(seen.toBytes());
        assertThat(loaded.extent(wall, 7000)).isEqualTo(seen.extent(wall, 7000));
        assertThat(loaded.extent(other, 70)).containsExactly(0.0, 1.0);

        loaded.retain(Set.of(wall));
        assertThat(loaded.extent(other, 70)).isNull();
        assertThat(SeenWalls.fromBytes(new byte[0]).extent(wall, 70)).isNull();
    }
}
