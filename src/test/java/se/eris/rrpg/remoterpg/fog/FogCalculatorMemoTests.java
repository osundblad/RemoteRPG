package se.eris.rrpg.remoterpg.fog;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.WallDto;

import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Random;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The fields of vision kept from one calculation to the next ({@link FogCalculator.Memo}): a PC that moves leaves the
 * others' and the lamps' as they were, so only its own is worked out; with other walls or objects everything is
 * worked out anew; and what comes of it all is what working everything out every time gives.
 */
class FogCalculatorMemoTests {

    private static final UUID SESSION = UUID.randomUUID();
    private static final UUID MAP = UUID.randomUUID();
    private static final int SIZE = 1400;

    private static WallDto wall(double x1, double y1, double x2, double y2) {
        return WallDto.from(new Wall(SESSION, MAP, x1, y1, x2, y2, WallKind.WALL));
    }

    /** An object of 2 by 2 squares with its middle at ({@code x}, {@code y}) that blocks the view. */
    private static MapObjectDto pillar(double x, double y) {
        MapObject object = new MapObject(SESSION, MAP, "Pillar", null, x, y, 2, 2, 0);
        object.setBlocksVision(true);
        return MapObjectDto.from(object);
    }

    /** All that a calculation gives. */
    private record Result(byte[] visible, byte[] seenWalls, byte[] sight, byte[] litSight) {

        @Override
        public boolean equals(Object other) {
            return other instanceof Result(byte[] v, byte[] w, byte[] s, byte[] l) && Arrays.equals(visible, v)
                    && Arrays.equals(seenWalls, w) && Arrays.equals(sight, s) && Arrays.equals(litSight, l);
        }

        @Override
        public int hashCode() {
            return Arrays.hashCode(visible);
        }

        @Override
        public String toString() {
            return "Result of " + new FogGridView(visible).set() + " cells seen";
        }
    }

    private record FogGridView(byte[] bytes) {
        int set() {
            int set = 0;
            for (byte b : bytes) {
                set += Integer.bitCount(b & 0xff);
            }
            return set;
        }
    }

    private static Result see(List<WallDto> walls, List<MapObjectDto> objects, List<FogCalculator.Eye> eyes,
                              List<Lamp> lamps, FogCalculator.Memo memo) {
        FogGrid visible = FogGrid.empty(0, 0, SIZE, SIZE);
        SeenWalls seenWalls = SeenWalls.none();
        FogCalculator.Seen seen = memo == null ? FogCalculator.see(walls, objects, eyes, lamps, visible, seenWalls)
                : FogCalculator.see(walls, objects, eyes, lamps, visible, seenWalls, memo);
        return new Result(visible.toBytes(), seenWalls.toBytes(), seen.sight(), seen.litSight());
    }

    private static List<WallDto> walls(Random random, int count) {
        List<WallDto> walls = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            double x = random.nextInt(SIZE);
            double y = random.nextInt(SIZE);
            walls.add(wall(x, y, x + random.nextInt(300) - 150, y + random.nextInt(300) - 150));
        }
        return List.copyOf(walls);
    }

    private static FogCalculator.Eye eye(Random random) {
        return new FogCalculator.Eye(random.nextInt(SIZE), random.nextInt(SIZE), 4 + random.nextInt(8),
                random.nextInt(3));
    }

    @Test
    void aPcThatMovesLeavesTheOthersFieldsOfVisionKept_onlyItsOwnIsWorkedOut() {
        List<WallDto> walls = walls(new Random(1), 40);
        List<MapObjectDto> objects = List.of(pillar(700, 700));
        FogCalculator.Memo memo = new FogCalculator.Memo();
        List<FogCalculator.Eye> eyes = new ArrayList<>(List.of(new FogCalculator.Eye(200, 200, 6, 0),
                new FogCalculator.Eye(900, 300, 6, 0), new FogCalculator.Eye(400, 1000, 6, 0)));

        Result first = see(walls, objects, eyes, null, memo);
        assertThat(memo.workedOut()).isEqualTo(3);
        assertThat(first).isEqualTo(see(walls, objects, eyes, null, null));

        assertThat(see(walls, objects, eyes, null, memo)).as("nobody moved").isEqualTo(first);
        assertThat(memo.workedOut()).isEqualTo(3);

        eyes.set(1, new FogCalculator.Eye(950, 350, 6, 0));
        Result moved = see(walls, objects, eyes, null, memo);
        assertThat(memo.workedOut()).as("the one that moved").isEqualTo(4);
        assertThat(moved).isEqualTo(see(walls, objects, eyes, null, null)).isNotEqualTo(first);

        eyes.set(1, new FogCalculator.Eye(900, 300, 6, 0));
        assertThat(see(walls, objects, eyes, null, memo)).as("back where it stood").isEqualTo(first);
        assertThat(memo.workedOut()).isEqualTo(4);

        eyes.set(0, new FogCalculator.Eye(200, 200, 9, 0));
        assertThat(see(walls, objects, eyes, null, memo)).as("one that sees further")
                .isEqualTo(see(walls, objects, eyes, null, null));
        assertThat(memo.workedOut()).isEqualTo(5);
    }

    /** A PC at 300, 700 looks right down a corridor; a wall drawn across it at x 500 must hide what is beyond. */
    @Test
    void aWallDrawnSinceIsNotSeenThrough_theKeptFieldsOfVisionAreOfOtherWalls() {
        List<WallDto> open = List.of(wall(0, 600, 1400, 600), wall(0, 800, 1400, 800));
        List<FogCalculator.Eye> eyes = List.of(new FogCalculator.Eye(300, 700, 12, 0));
        FogCalculator.Memo memo = new FogCalculator.Memo();
        FogGrid before = FogGrid.fromBytes(0, 0, SIZE, SIZE, see(open, List.of(), eyes, null, memo).visible());
        assertThat(before.at(900, 700)).isTrue();

        List<WallDto> closed = new ArrayList<>(open);
        closed.add(wall(500, 600, 500, 800));
        Result after = see(List.copyOf(closed), List.of(), eyes, null, memo);

        FogGrid visible = FogGrid.fromBytes(0, 0, SIZE, SIZE, after.visible());
        assertThat(visible.at(900, 700)).as("beyond the new wall").isFalse();
        assertThat(visible.at(400, 700)).isTrue();
        assertThat(after).isEqualTo(see(List.copyOf(closed), List.of(), eyes, null, null));
        assertThat(memo.workedOut()).as("anew, of the new walls").isEqualTo(1);

        // And the wall taken away again: seen through at once.
        Result reopened = see(open, List.of(), eyes, null, memo);
        assertThat(FogGrid.fromBytes(0, 0, SIZE, SIZE, reopened.visible()).at(900, 700)).isTrue();
    }

    /** The same walls in another list are other walls to the memo: nothing is taken for the same that may not be. */
    @Test
    void anEqualListOfWallsIsNotTakenForTheSame() {
        List<WallDto> walls = walls(new Random(2), 10);
        List<FogCalculator.Eye> eyes = List.of(new FogCalculator.Eye(300, 700, 6, 0));
        FogCalculator.Memo memo = new FogCalculator.Memo();
        see(walls, List.of(), eyes, null, memo);

        see(new ArrayList<>(walls), List.of(), eyes, null, memo);

        assertThat(memo.workedOut()).as("counted from the new list on").isEqualTo(1);
        assertThat(memo.kept()).isEqualTo(1);
    }

    @Test
    void anObjectPutInTheWaySinceBlocksTheView() {
        List<WallDto> walls = List.of(wall(0, 600, 1400, 600), wall(0, 800, 1400, 800));
        List<FogCalculator.Eye> eyes = List.of(new FogCalculator.Eye(300, 700, 12, 0));
        List<MapObjectDto> none = List.of();
        FogCalculator.Memo memo = new FogCalculator.Memo();
        assertThat(FogGrid.fromBytes(0, 0, SIZE, SIZE, see(walls, none, eyes, null, memo).visible()).at(1000, 700))
                .isTrue();

        // Four squares wide and high: it fills the corridor from wall to wall.
        MapObject block = new MapObject(SESSION, MAP, "Block", null, 600, 700, 4, 4, 0);
        block.setBlocksVision(true);
        List<MapObjectDto> blocked = List.of(MapObjectDto.from(block));
        Result after = see(walls, blocked, eyes, null, memo);

        assertThat(FogGrid.fromBytes(0, 0, SIZE, SIZE, after.visible()).at(1000, 700)).as("behind the block")
                .isFalse();
        assertThat(after).isEqualTo(see(walls, blocked, eyes, null, null));
    }

    @Test
    void theLampsLightIsKeptToo_onADarkMap_andALampThatMovesIsWorkedOutAgain() {
        List<WallDto> walls = walls(new Random(3), 40);
        List<MapObjectDto> objects = List.of();
        List<FogCalculator.Eye> eyes = List.of(new FogCalculator.Eye(300, 300, 10, 1));
        List<Lamp> lamps = new ArrayList<>(List.of(new Lamp(400, 400, 280, true), new Lamp(1000, 900, 280, true),
                new Lamp(700, 200, 140, false)));
        FogCalculator.Memo memo = new FogCalculator.Memo();

        Result first = see(walls, objects, eyes, lamps, memo);
        // Two lamps with shadows, and the eye's two: what it sees in the dark, and what it sees lit.
        assertThat(memo.workedOut()).isEqualTo(4);
        assertThat(first).isEqualTo(see(walls, objects, eyes, lamps, null));
        assertThat(see(walls, objects, eyes, lamps, memo)).isEqualTo(first);
        assertThat(memo.workedOut()).isEqualTo(4);

        lamps.set(1, new Lamp(1010, 900, 280, true));
        assertThat(see(walls, objects, eyes, lamps, memo)).isEqualTo(see(walls, objects, eyes, lamps, null));
        assertThat(memo.workedOut()).as("the lamp that moved").isEqualTo(5);

        assertThat(FogCalculator.shine(walls, objects, lamps, memo))
                .usingElementComparator((a, b) -> Arrays.equals(a.polygon(), b.polygon())
                        && a.faces().equals(b.faces()) ? 0 : 1)
                .isEqualTo(FogCalculator.shine(walls, objects, lamps));
        assertThat(memo.workedOut()).as("the light is what the fog worked out").isEqualTo(5);
    }

    @ParameterizedTest
    @ValueSource(longs = {1, 2, 3, 4, 5, 6})
    void aGameOfMovesAndChangesComesOutAsWorkingEverythingOutEveryTime(long seed) {
        Random random = new Random(seed);
        List<WallDto> walls = walls(random, 60);
        List<MapObjectDto> objects = List.of(pillar(random.nextInt(SIZE), random.nextInt(SIZE)));
        List<FogCalculator.Eye> eyes = new ArrayList<>();
        for (int i = 0; i < 4; i++) {
            eyes.add(eye(random));
        }
        List<Lamp> lamps = seed % 2 == 0 ? null : new ArrayList<>(List.of(
                new Lamp(random.nextInt(SIZE), random.nextInt(SIZE), 300, true),
                new Lamp(random.nextInt(SIZE), random.nextInt(SIZE), 200, true)));
        FogCalculator.Memo memo = new FogCalculator.Memo();

        for (int step = 0; step < 40; step++) {
            switch (random.nextInt(8)) {
                case 0 -> walls = walls(random, 60);
                case 1 -> objects = List.of(pillar(random.nextInt(SIZE), random.nextInt(SIZE)));
                case 2 -> {
                    if (lamps != null) {
                        lamps.set(random.nextInt(lamps.size()),
                                new Lamp(random.nextInt(SIZE), random.nextInt(SIZE), 250, true));
                    }
                }
                default -> eyes.set(random.nextInt(eyes.size()), eye(random));
            }

            assertThat(see(walls, objects, eyes, lamps, memo)).as("step %s", step)
                    .isEqualTo(see(walls, objects, eyes, lamps, null));
        }
    }

    @Test
    void whatIsExploredAlongAWayIsTheSameWithAMemo_andItsSpotsAreNotKept() {
        Random random = new Random(5);
        List<WallDto> walls = walls(random, 60);
        List<MapObjectDto> objects = List.of(pillar(700, 700));
        List<Lamp> lamps = List.of(new Lamp(400, 400, 300, true));
        List<FogCalculator.Eye> way = new ArrayList<>();
        for (int i = 0; i < 12; i++) {
            way.add(new FogCalculator.Eye(200 + i * 70, 300 + i * 40, 8, 1));
        }
        List<FogCalculator.Walk> walks = List.of(new FogCalculator.Walk(way, new Lamp(0, 0, 140, true), null));
        FogCalculator.Memo memo = new FogCalculator.Memo();
        see(walls, objects, List.of(way.getLast()), lamps, memo);
        int workedOut = memo.workedOut();
        int kept = memo.kept();

        FogGrid explored = FogGrid.empty(0, 0, SIZE, SIZE);
        SeenWalls seenWalls = SeenWalls.none();
        FogCalculator.explore(walls, objects, walks, lamps, explored, seenWalls, Duration.ofMinutes(1), memo);

        FogGrid plain = FogGrid.empty(0, 0, SIZE, SIZE);
        SeenWalls plainWalls = SeenWalls.none();
        FogCalculator.explore(walls, objects, walks, lamps, plain, plainWalls, Duration.ofMinutes(1));
        assertThat(explored.toBytes()).isEqualTo(plain.toBytes());
        assertThat(seenWalls.toBytes()).isEqualTo(plainWalls.toBytes());
        assertThat(explored.cardinality()).isPositive();
        // Each spot is passed once: neither its view nor the light of the lamp carried there is kept.
        assertThat(memo.kept()).isEqualTo(kept);
        assertThat(memo.workedOut()).isEqualTo(workedOut);
    }

    @Test
    void noMoreFieldsOfVisionAreKeptThanAMapsPcsAndLampsNeed() {
        List<WallDto> walls = walls(new Random(6), 20);
        FogCalculator.Memo memo = new FogCalculator.Memo();
        FogCalculator.Eye stays = new FogCalculator.Eye(700, 700, 6, 0);

        for (int i = 0; i < 300; i++) {
            see(walls, List.of(), List.of(stays, new FogCalculator.Eye(100 + i, 100, 6, 0)), null, memo);
        }

        assertThat(memo.kept()).isEqualTo(64);
        // The one asked for every time is never the one let go.
        assertThat(memo.workedOut()).isEqualTo(301);
    }

    /**
     * Short walls side by side all the way round (700, 665), {@code radius} away and each {@code length} long: every
     * one of them in view from the eyes below, which see 30 squares.
     */
    private static List<WallDto> fence(int count, double radius, double length) {
        List<WallDto> walls = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            double angle = 2 * Math.PI * i / count;
            double x = 700 + radius * Math.cos(angle);
            double y = 665 + radius * Math.sin(angle);
            walls.add(wall(x, y, x - length * Math.sin(angle), y + length * Math.cos(angle)));
        }
        return List.copyOf(walls);
    }

    /** What a map may keep of fields of vision, in the numbers they hold: about a megabyte. */
    private static final int MOST_NUMBERS = 1 << 17;

    @Test
    void whatIsKeptOfAMapFullOfWallsHoldsNoMoreThanAMapMay_theLastAskedForStaying() {
        // A corner at both ends of every wall, and the stretch seen of it: tens of thousands of numbers a field of vision
        List<WallDto> walls = fence(2000, 1500, 3);
        FogCalculator.Memo memo = new FogCalculator.Memo();

        for (int spot = 0; spot < 8; spot++) {
            List<FogCalculator.Eye> eyes = List.of(new FogCalculator.Eye(455 + 70 * spot, 665, 30, 0));
            assertThat(see(walls, List.of(), eyes, null, memo)).as("spot %d", spot)
                    .isEqualTo(see(walls, List.of(), eyes, null, null));
            assertThat(memo.keptNumbers()).as("after spot %d", spot).isPositive().isLessThanOrEqualTo(MOST_NUMBERS);
        }

        assertThat(memo.kept()).as("kept of the eight").isBetween(1, 7);
        // The last asked for is among those kept: asked again, it is not worked out again.
        see(walls, List.of(), List.of(new FogCalculator.Eye(455 + 70 * 7, 665, 30, 0)), null, memo);
        assertThat(memo.workedOut()).isEqualTo(8);
    }

    @Test
    void aFieldOfVisionThatHoldsMoreThanAMapMayKeepIsWorkedOutEveryTime() {
        // Four corners to a wall, its two ends and where the view goes on past each: more numbers than may be kept
        List<WallDto> walls = fence(18_000, 2000, 0.55);
        List<FogCalculator.Eye> eyes = List.of(new FogCalculator.Eye(700, 665, 30, 0));
        FogCalculator.Memo memo = new FogCalculator.Memo();

        Result first = see(walls, List.of(), eyes, null, memo);
        assertThat(see(walls, List.of(), eyes, null, memo)).isEqualTo(first).isEqualTo(see(walls, List.of(), eyes, null,
                null));

        assertThat(memo.kept()).isZero();
        assertThat(memo.keptNumbers()).isZero();
        assertThat(memo.workedOut()).isEqualTo(2);
    }

    @Test
    void aFieldOfVisionAmongManyDarknessesHoldsNoMoreThanAmongOne() {
        // The view into a darkness is followed in the same directions for all of them: a ray each, however many
        FogCalculator.Memo one = new FogCalculator.Memo();
        FogCalculator.Memo many = new FogCalculator.Memo();
        List<FogCalculator.Eye> eyes = List.of(new FogCalculator.Eye(665, 665, 30, 0));

        see(List.of(), darknesses(1), eyes, null, one);
        see(List.of(), darknesses(130), eyes, null, many);

        assertThat(many.kept()).isEqualTo(1);
        assertThat(many.keptNumbers()).isPositive().isLessThanOrEqualTo(2 * one.keptNumbers());
    }

    /** Darknesses of 30 by 30 squares, each a little beside the last, in all of which the eye above stands. */
    private static List<MapObjectDto> darknesses(int count) {
        List<MapObjectDto> objects = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            MapObject dark = new MapObject(SESSION, MAP, "Dark", null, 700 + i % 25, 700 + i / 25, 30, 30, i);
            dark.setVisionLimit(2);
            objects.add(MapObjectDto.from(dark));
        }
        return List.copyOf(objects);
    }
}
