package se.eris.rrpg.remoterpg.fog;

import org.junit.jupiter.api.Test;

import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import java.util.Set;
import java.util.UUID;
import java.util.stream.IntStream;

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

    /** From 70 to 140 px, but for rounding: pieces 2 and 3, and neither neighbor. */
    @Test
    void roundingMarksNoPieceBesideWhatWasSeen() {
        SeenWalls seen = SeenWalls.none();
        seen.mark(wall, 700, (70 - 1e-9) / 700, (140 + 1e-9) / 700);

        assertThat(seen.extent(wall, 700)).containsExactly(70 / 700.0, 140 / 700.0);
    }

    /**
     * A wall met by another right where two pieces of it do: the pieces beyond are hidden from everywhere on the near
     * side of the other. The darknesses are all to the left, and add many rays all the way round.
     */
    @Test
    void nothingOfAWallIsSeenBeyondOneThatEndsOnIt() {
        List<Visibility.Darkness> darkness = IntStream.range(0, 300).mapToObj(i -> new Visibility.Darkness(
                new double[]{100, 5 * i, 104, 5 * i, 104, 5 * i + 4, 100, 5 * i + 4}, 0)).toList();
        Random random = new Random(1);
        for (int room = 0; room < 20; room++) {
            double x = 700 + 35 * random.nextInt(20);
            double y = 700 + 35 * random.nextInt(20);
            int side = room % 2 == 0 ? 1 : -1;
            double end = x - side * 35 * (1 + random.nextInt(10));
            Segment along = random.nextBoolean() ? new Segment(end, y, x + side * 560, y)
                    : new Segment(x + side * 560, y, end, y);
            List<Segment> walls = List.of(along, new Segment(x, y, x, y + 700));
            for (int spot = 0; spot < 40; spot++) {
                Visibility.Sight sight = Visibility.sight(x + side * 35 * (1 + random.nextInt(8)),
                        y + 35 * (1 + random.nextInt(8)), 1400, walls, darkness);

                SeenWalls seen = SeenWalls.none();
                sight.glimpses().stream().filter(glimpse -> glimpse.wall() == 0)
                        .forEach(glimpse -> seen.mark(wall, along.length(), glimpse.from(), glimpse.to()));

                assertThat(seen.seenAt(wall, along.length(), along.along(x - side, y))).isFalse();
                assertThat(seen.seenAt(wall, along.length(), along.along(x + side, y))).isTrue();
            }
        }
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
