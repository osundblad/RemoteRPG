package se.eris.rrpg.remoterpg.fog;

import org.junit.jupiter.api.Test;

import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;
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
    void aPointAlongAWallIsSeenWhenItsPieceIs() {
        SeenWalls seen = SeenWalls.none();
        seen.mark(wall, 70, 0.5, 0.6); // the second of two pieces

        assertThat(seen.seenAt(wall, 70, 0.5)).isTrue();
        assertThat(seen.seenAt(wall, 70, 1)).isTrue();
        assertThat(seen.seenAt(wall, 70, 0.4)).isFalse();
        assertThat(seen.seenAt(UUID.randomUUID(), 70, 0.5)).isFalse();
        assertThat(seen.seenAt(wall, 0, 0.5)).isFalse();
    }

    /** Walls that moved are forgotten, the others kept; whether any of them had been seen. */
    @Test
    void forgetsWallsThatMoved_andSaysWhetherAnyWasSeen() {
        SeenWalls seen = SeenWalls.none();
        UUID moved = UUID.randomUUID();
        UUID kept = UUID.randomUUID();
        seen.mark(moved, 350, 0, 1);
        seen.mark(kept, 350, 0, 1);

        assertThat(seen.forget(List.of(moved, UUID.randomUUID()))).isTrue();
        assertThat(seen.forget(List.of(moved))).isFalse();

        assertThat(seen.seenAt(moved, 350, 0.5)).isFalse();
        assertThat(seen.seenAt(kept, 350, 0.5)).isTrue();
    }

    @Test
    void theLastPieceOfAWallMayBeShorter() {
        SeenWalls seen = SeenWalls.none();
        seen.mark(wall, 100, 0.95, 1);

        assertThat(seen.extent(wall, 100)).containsExactly(0.7, 1.0);
    }

    /** The same pieces are the same bytes, however they were seen, so a fog that has not changed is not saved again. */
    @Test
    void theSamePiecesAreWrittenAsTheSameBytes_withTheWallsInTheOrderOfTheirIds() {
        Random random = new Random(7);
        List<UUID> walls = new ArrayList<>();
        for (int i = 0; i < 300; i++) {
            walls.add(new UUID(random.nextLong(), random.nextLong()));
        }
        SeenWalls forwards = SeenWalls.none();
        walls.forEach(id -> forwards.mark(id, 700, 0, 0.5));
        SeenWalls backwards = SeenWalls.none();
        walls.reversed().forEach(id -> backwards.mark(id, 700, 0, 0.5));

        byte[] bytes = forwards.toBytes();
        assertThat(backwards.toBytes()).isEqualTo(bytes);
        assertThat(SeenWalls.fromBytes(bytes).toBytes()).isEqualTo(bytes);
        List<UUID> written = new ArrayList<>();
        ByteBuffer buffer = ByteBuffer.wrap(bytes);
        while (buffer.hasRemaining()) {
            written.add(new UUID(buffer.getLong(), buffer.getLong()));
            int length = Short.toUnsignedInt(buffer.getShort());
            buffer.position(buffer.position() + length);
        }
        assertThat(written).isSorted().containsExactlyInAnyOrderElementsOf(walls);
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
