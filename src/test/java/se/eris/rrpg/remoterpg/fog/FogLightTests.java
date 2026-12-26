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
import java.util.List;
import java.util.Random;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** What PCs see on a dark map. Places are in squares of 70 pixels, on a board 20 by 20 of them. */
class FogLightTests {

    private static final UUID SESSION = UUID.randomUUID();
    private static final UUID MAP = UUID.randomUUID();
    private static final int SIZE = 20 * 70;

    private final List<WallDto> walls = new ArrayList<>();
    private final List<MapObjectDto> objects = new ArrayList<>();
    private final List<Lamp> lamps = new ArrayList<>();
    private final List<FogCalculator.Eye> eyes = new ArrayList<>();
    private FogGrid visible;
    private SeenWalls seenWalls;

    private WallDto wall(double x1, double y1, double x2, double y2) {
        WallDto wall = WallDto.from(new Wall(SESSION, MAP, x1 * 70, y1 * 70, x2 * 70, y2 * 70, WallKind.WALL));
        walls.add(wall);
        return wall;
    }

    private void lamp(double x, double y, double squares) {
        lamps.add(new Lamp(x * 70, y * 70, squares * 70, true));
    }

    private void eye(double x, double y, int squares, int dark) {
        eyes.add(new FogCalculator.Eye(x * 70, y * 70, squares, dark));
    }

    private void look() {
        visible = FogGrid.empty(0, 0, SIZE, SIZE);
        seenWalls = SeenWalls.none();
        FogCalculator.see(walls, objects, eyes, lamps, visible, seenWalls);
    }

    private boolean sees(double x, double y) {
        return visible.at(x * 70, y * 70);
    }

    @Test
    void inTheDarkNothingIsSeen_norTold() {
        wall(5, 0, 5, 20);
        eye(3, 10, 10, 0);

        look();

        assertThat(visible.cardinality()).isZero();
        assertThat(seenWalls.extent(walls.getFirst().id(), SIZE)).isNull();
    }

    @Test
    void whatIsSeenWithoutLightIsToldApart_andSeenAsEver() {
        lamp(10, 10, 2);
        eye(3, 10, 10, 2);
        look();
        FogGrid dim = visible.emptied();
        FogGrid both = visible.emptied();

        FogCalculator.see(walls, objects, eyes, lamps, both, dim, SeenWalls.none(), Duration.ofMinutes(1),
                new FogCalculator.Memo());

        assertThat(both.toBase64()).isEqualTo(visible.toBase64());
        assertThat(dim.at(4 * 70, 10 * 70)).isTrue();
        assertThat(dim.at(10 * 70, 10 * 70)).as("lit").isFalse();
        assertThat(both.at(10 * 70, 10 * 70)).isTrue();
        assertThat(both.covers(dim)).isTrue();
    }

    /** Else a pillar right beside a PC would be drawn dark, with all around it dim. */
    @Test
    void aBlockingObjectInViewIsSeenWithoutLightToo() {
        MapObject pillar = new MapObject(SESSION, MAP, "Pillar", null, 6 * 70, 10 * 70, 2, 2, 1);
        pillar.setBlocksVision(true);
        objects.add(MapObjectDto.from(pillar));
        eye(3, 10, 10, 5);
        visible = FogGrid.empty(0, 0, SIZE, SIZE);
        FogGrid dim = visible.emptied();

        FogCalculator.see(walls, objects, eyes, lamps, visible, dim, SeenWalls.none(), Duration.ofMinutes(1),
                new FogCalculator.Memo());

        assertThat(dim.at(6 * 70, 10 * 70)).as("all of it").isTrue();
        assertThat(dim.at(7.5 * 70, 10 * 70)).as("not behind it").isFalse();
        assertThat(visible.toBase64()).isEqualTo(dim.toBase64());
    }

    @Test
    void aBlockingObjectSeenByALampsLightIsDimAtTheLeastToo() {
        MapObject pillar = new MapObject(SESSION, MAP, "Pillar", null, 10 * 70, 10 * 70, 2, 2, 1);
        pillar.setBlocksVision(true);
        objects.add(MapObjectDto.from(pillar));
        eye(4, 10, 20, 0);
        lamp(7, 10, 2.5);
        visible = FogGrid.empty(0, 0, SIZE, SIZE);
        FogGrid dim = visible.emptied();

        FogCalculator.see(walls, objects, eyes, lamps, visible, dim, SeenWalls.none(), Duration.ofMinutes(1),
                new FogCalculator.Memo());

        assertThat(dim.at(10 * 70, 10 * 70)).as("the pillar").isTrue();
        assertThat(dim.at(7 * 70, 10 * 70)).as("the lit floor").isFalse();
        assertThat(visible.at(7 * 70, 10 * 70)).isTrue();
        assertThat(visible.covers(dim)).isTrue();
    }

    @Test
    void aLitPlaceIsSeenFromTheDark_asFarAsVisionReaches() {
        lamp(10, 10, 2);
        eye(3, 10, 10, 0);

        look();

        assertThat(sees(9, 10)).isTrue();
        assertThat(sees(11.5, 10)).isTrue();
        assertThat(sees(6, 10)).as("dark between").isFalse();
        assertThat(sees(3, 10)).as("where it stands").isFalse();

        eyes.clear();
        eye(3, 10, 6, 0);
        look();
        assertThat(sees(8.7, 10)).isTrue();
        assertThat(sees(9.5, 10)).as("beyond its vision").isFalse();
    }

    @Test
    void darkSightSeesWithoutLight_withinVision() {
        eye(10, 10, 6, 3);
        look();
        assertThat(sees(12.5, 10)).isTrue();
        assertThat(sees(13.5, 10)).isFalse();

        eyes.clear();
        eye(10, 10, 2, 30);
        look();
        assertThat(sees(11.5, 10)).isTrue();
        assertThat(sees(12.5, 10)).isFalse();
    }

    @Test
    void aWallStopsLight_andNoStripShinesThrough() {
        wall(10, 0, 10, 20);
        lamp(9, 10, 4);
        eye(13, 10, 10, 0);

        look();

        assertThat(visible.cardinality()).isZero();
        assertThat(seenWalls.extent(walls.getFirst().id(), SIZE)).isNull();
    }

    /** The wall is right of the middles of the cells from 560 to 574 pixels across, so a lamp in them may be behind it. */
    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void aLampJustBehindAWallShowsNothingOnThisSide_butAPcsLightsWhereThePcStands(boolean carriedByPc) {
        wall(570 / 70.0, 0, 570 / 70.0, 20);
        lamps.add(new Lamp(572, 700, 210, true, carriedByPc));
        eye(5, 10, 10, 0);

        look();

        assertThat(sees(572 / 70.0, 10)).isEqualTo(carriedByPc);
        assertThat(visible.cardinality()).isEqualTo(carriedByPc ? 1 : 0);
    }

    /** A lamp on the way, and the PC's own torch as it goes by: only the torch lights the cell across the wall. */
    @Test
    void onAWayThePcsTorchLightsTheCellItStandsIn_andALampBehindAWallDoesNot() {
        wall(570 / 70.0, 0, 570 / 70.0, 20);
        lamps.add(new Lamp(572, 700, 210, true));
        eye(5, 10, 10, 0);
        explore(new FogCalculator.Walk(eyes, null, null));
        assertThat(visible.cardinality()).isZero();

        lamps.clear();
        eyes.clear();
        eye(572 / 70.0, 10, 10, 0);
        explore(new FogCalculator.Walk(eyes, new Lamp(0, 0, 70, true), null));
        assertThat(sees(572 / 70.0, 10)).isTrue();
    }

    @Test
    void aLightNotStoppedByWallsShinesThroughThem_butIsSeenOnlyOnThisSide() {
        wall(10, 0, 10, 20);
        lamps.add(new Lamp(9 * 70, 10 * 70, 4 * 70, false));
        eye(13, 10, 10, 0);

        look();

        assertThat(sees(11, 10)).isTrue();
        assertThat(sees(9, 10)).isFalse();
    }

    @Test
    void onlyTheLitFaceOfAWallIsKnown() {
        WallDto wall = wall(10, 0, 10, 20);
        lamp(8, 10, 3);
        eye(7, 3, 20, 0);

        look();

        double[] extent = seenWalls.extent(wall.id(), SIZE);
        // The light reaches sqrt(5) squares up and down the wall, in pieces of half a square.
        assertThat(extent[0] * 20).isBetween(7.0, 8.0);
        assertThat(extent[1] * 20).isBetween(12.0, 13.0);
    }

    @Test
    void aWallLitOnItsOtherSideOnlyStaysUnknown() {
        WallDto wall = wall(10, 5, 10, 15);
        lamp(12, 10, 2.1);
        lamp(7, 2, 1); // something else to see
        eye(7, 10, 20, 0);

        look();

        assertThat(sees(7, 2)).isTrue();
        assertThat(seenWalls.extent(wall.id(), 10 * 70)).isNull();
    }

    @Test
    void aBlockingObjectIsSeenWhenLightFallsOnASideInView() {
        MapObject pillar = new MapObject(SESSION, MAP, "Pillar", null, 10 * 70, 10 * 70, 2, 2, 1);
        pillar.setBlocksVision(true);
        objects.add(MapObjectDto.from(pillar));
        eye(4, 10, 20, 0);
        lamp(14, 10, 3.5);
        look();
        assertThat(sees(10, 10)).as("lit from behind").isFalse();

        lamp(7, 10, 2.5);
        look();
        assertThat(sees(10, 10)).isTrue();
    }

    /** The object a PC stands on is left out of what blocks its view, and the other objects are still told apart. */
    @Test
    void aPcOnABlockingObjectSeesOutOfIt_andTheOthersStillBlock() {
        wall(1, 1, 2, 1);
        for (double x : new double[]{4, 8, 12}) {
            MapObject pillar = new MapObject(SESSION, MAP, "Pillar", null, x * 70, 10 * 70, 2, 2, 1);
            pillar.setBlocksVision(true);
            objects.add(MapObjectDto.from(pillar));
        }
        eye(4, 10, 20, 0);
        lamp(6, 10, 1.5);
        lamp(10, 10, 1.5);
        look();
        assertThat(sees(6, 10)).isTrue();
        assertThat(sees(8, 10)).as("the pillar the light falls on").isTrue();
        assertThat(sees(10, 10)).as("lit, but behind that pillar").isFalse();
        assertThat(sees(12, 10)).as("the pillar behind it").isFalse();

        eyes.clear();
        eye(10, 10, 20, 0);
        look();
        assertThat(sees(12, 10)).as("seen from between the pillars").isTrue();
        assertThat(sees(4, 10)).isFalse();
    }

    @Test
    void aLightInABlockingObjectShinesOut_andDarknessSwallowsLight() {
        MapObject brazier = new MapObject(SESSION, MAP, "Brazier", null, 10 * 70, 10 * 70, 1, 1, 1);
        brazier.setBlocksVision(true);
        objects.add(MapObjectDto.from(brazier));
        lamp(10, 10, 4);
        eye(5, 10, 20, 0);
        look();
        assertThat(sees(8, 10)).isTrue();

        MapObject darkness = new MapObject(SESSION, MAP, "Darkness", null, 7.5 * 70, 10 * 70, 2, 6, 2);
        darkness.setVisionLimit(0);
        objects.add(MapObjectDto.from(darkness));
        look();
        assertThat(sees(8, 10)).isFalse();
        assertThat(sees(6, 10)).isFalse();
    }

    /**
     * A PC that sees no distance (the GM's preview PC on a map whose default vision is 0) sees nothing, not even a lit
     * spot it stands on, on a dark map and on one that is not.
     */
    @Test
    void aPcThatSeesNoDistanceSeesNothing() {
        wall(5, 0, 5, 20);
        lamp(3, 10, 5);
        eye(3, 10, 0, 0);

        look();

        assertThat(visible.cardinality()).isZero();
        FogGrid day = FogGrid.empty(0, 0, SIZE, SIZE);
        FogCalculator.see(walls, objects, eyes, null, day, SeenWalls.none());
        assertThat(day.cardinality()).isZero();
    }

    @Test
    void aMapThatIsNotDarkIsSeenAsEver() {
        wall(10, 0, 10, 20);
        eye(7, 10, 5, 0);
        lamp(12, 10, 3);
        visible = FogGrid.empty(0, 0, SIZE, SIZE);

        FogCalculator.see(walls, objects, eyes, null, visible, SeenWalls.none());

        assertThat(sees(3, 10)).as("no light needed").isTrue();
        assertThat(sees(9.5, 10)).isTrue();
        assertThat(sees(12, 10)).as("behind the wall").isFalse();
        assertThat(sees(1, 10)).as("beyond its vision").isFalse();
    }

    /**
     * On maps made at random: a PC sees a cell only if it would in daylight and a lamp lights it, and knows no wall it
     * would not in daylight.
     */
    @ParameterizedTest
    @ValueSource(longs = {1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30})
    void playersGetNothingBeyondWhatIsLit(long seed) {
        Random random = new Random(seed);
        for (int i = 0; i < 25; i++) {
            double x = random.nextDouble() * 20;
            double y = random.nextDouble() * 20;
            wall(x, y, x + random.nextDouble() * 8 - 4, y + random.nextDouble() * 8 - 4);
        }
        for (int i = 0; i < 4; i++) {
            lamp(random.nextDouble() * 20, random.nextDouble() * 20, 1 + random.nextDouble() * 4);
        }
        eye(random.nextDouble() * 20, random.nextDouble() * 20, 12, 0);
        FogGrid day = FogGrid.empty(0, 0, SIZE, SIZE);
        SeenWalls dayWalls = SeenWalls.none();
        FogCalculator.see(walls, objects, eyes, null, day, dayWalls);
        List<FogGrid> shining = FogCalculator.lit(walls, objects, lamps, day.emptied(), FogCalculator.NO_LIMIT,
                new FogCalculator.Memo()).stream().map(cells -> {
                    FogGrid grid = day.emptied();
                    grid.add(cells);
                    return grid;
                }).toList();

        look();

        for (int col = 0; col < visible.cols(); col++) {
            for (int row = 0; row < visible.rows(); row++) {
                double x = (col + 0.5) * visible.cell();
                double y = (row + 0.5) * visible.cell();
                boolean lit = false;
                for (int i = 0; i < lamps.size(); i++) {
                    boolean byThis = shining.get(i).get(col, row);
                    assertThat(byThis && Math.hypot(x - lamps.get(i).x(), y - lamps.get(i).y())
                            > lamps.get(i).radius()).as("lit past its reach").isFalse();
                    lit |= byThis;
                }
                assertThat(visible.get(col, row)).isEqualTo(lit && day.get(col, row));
            }
        }
        for (WallDto wall : walls) {
            double[] extent = seenWalls.extent(wall.id(), wall.length());
            if (extent != null) {
                assertThat(dayWalls.extent(wall.id(), wall.length())).isNotNull();
            }
        }
    }

    @Test
    void waysGoneAreLitByEveryLampButTheOneThePcCarriesNow() {
        lamp(10, 10, 2);
        lamp(10, 10, 2); // another just like it
        lamp(3, 10, 2);
        eye(4, 10, 12, 0);

        // The PC carries the lamp at (3, 10) where it stands now, and carried none on its way.
        explore(new FogCalculator.Walk(eyes, null, lamps.get(2)));
        assertThat(sees(3, 10)).isFalse();
        assertThat(sees(10, 10)).isTrue();

        // Only one of two lamps alike is left out, and only for the PC that carries it.
        explore(new FogCalculator.Walk(eyes, null, lamps.getFirst()));
        assertThat(sees(3, 10)).isTrue();
        assertThat(sees(10, 10)).isTrue();

        // What it carried goes with it.
        lamps.clear();
        explore(new FogCalculator.Walk(eyes, new Lamp(0, 0, 70, true), null));
        assertThat(sees(4.5, 10)).isTrue();
        assertThat(sees(6, 10)).isFalse();
    }

    private void explore(FogCalculator.Walk walk) {
        visible = FogGrid.empty(0, 0, SIZE, SIZE);
        FogCalculator.explore(walls, objects, List.of(walk), lamps, visible, SeenWalls.none(), Duration.ofMinutes(1));
    }

    /**
     * The light carried shines from where the eye is, so what it shows is in view and lit without asking: no less than
     * a lamp standing there shows, and no wall that would not be in view on a map that is not dark.
     */
    @Test
    void theLightCarriedShowsWhatALampStandingThereWould_andNoWallOutOfView() {
        Random random = new Random(11);
        for (int round = 0; round < 40; round++) {
            walls.clear();
            for (int i = 0; i < 40; i++) {
                double x = random.nextDouble() * 20;
                double y = random.nextDouble() * 20;
                double angle = random.nextDouble() * Math.PI;
                wall(x, y, x + Math.cos(angle) * 2, y + Math.sin(angle) * 2);
            }
            Lamp lamp = new Lamp(700, 700, 280, true, true);
            FogCalculator.Eye eye = new FogCalculator.Eye(700, 700, 8, 0);
            FogGrid standing = FogGrid.empty(0, 0, SIZE, SIZE);
            SeenWalls byStanding = SeenWalls.none();
            FogCalculator.see(walls, List.of(), List.of(eye), List.of(lamp), standing, byStanding);
            SeenWalls inView = SeenWalls.none();
            FogCalculator.see(walls, List.of(), List.of(eye), null, FogGrid.empty(0, 0, SIZE, SIZE), inView);
            FogGrid carried = FogGrid.empty(0, 0, SIZE, SIZE);
            SeenWalls byCarried = SeenWalls.none();

            FogCalculator.explore(walls, List.of(), List.of(new FogCalculator.Walk(List.of(eye), lamp, null)),
                    List.of(), carried, byCarried, Duration.ofMinutes(1));

            assertThat(carried.toBytes()).isEqualTo(standing.toBytes());
            for (WallDto wall : walls) {
                for (double at = SeenWalls.PIECE / 2; at < wall.length(); at += SeenWalls.PIECE) {
                    double along = at / wall.length();
                    boolean seen = byCarried.seenAt(wall.id(), wall.length(), along);
                    assertThat(seen || !byStanding.seenAt(wall.id(), wall.length(), along)).isTrue();
                    assertThat(!seen || inView.seenAt(wall.id(), wall.length(), along)).isTrue();
                }
            }
        }
    }

    /** A wall, a pillar and a darkness in a row; nothing is worked out to tell what stands between two spots. */
    @Test
    void wallsObjectsAndDarknessStandBetweenTwoSpots_andNotTheObjectTheFirstIsIn() {
        wall(5, 0, 5, 20);
        MapObject pillar = new MapObject(SESSION, MAP, "Pillar", null, 10 * 70, 10 * 70, 2, 2, 1);
        pillar.setBlocksVision(true);
        objects.add(MapObjectDto.from(pillar));
        MapObject darkness = new MapObject(SESSION, MAP, "Darkness", null, 15 * 70, 10 * 70, 2, 2, 2);
        darkness.setVisionLimit(1);
        objects.add(MapObjectDto.from(darkness));
        FogCalculator.Memo memo = new FogCalculator.Memo();

        assertThat(open(4, 6, memo)).as("the wall").isFalse();
        assertThat(open(6, 8, memo)).isTrue();
        assertThat(open(8, 12, memo)).as("the pillar").isFalse();
        assertThat(open(10, 12, memo)).as("out of the pillar").isTrue();
        assertThat(open(12, 10, memo)).as("into the pillar").isFalse();
        assertThat(open(13, 15, memo)).as("into the darkness").isFalse();
        MapObject inside = new MapObject(SESSION, MAP, "Statue", null, 9.6 * 70, 10 * 70, 0.2, 0.2, 3);
        inside.setBlocksVision(true);
        objects.add(MapObjectDto.from(inside));
        assertThat(open(10, 9.4, new FogCalculator.Memo())).as("another object in the pillar").isFalse();
        assertThat(open(10, 12, new FogCalculator.Memo())).as("away from it").isTrue();
        assertThat(open(15, 17, memo)).as("out of the darkness").isFalse();
        assertThat(memo.workedOut()).isZero();
    }

    private boolean open(double fromX, double toX, FogCalculator.Memo memo) {
        return FogCalculator.nothingBetween(walls, objects, fromX * 70, 700, toX * 70, 700, memo);
    }

    @Test
    void pastItsTimeNothingMoreOfTheWaysIsExplored() {
        FogGrid explored = FogGrid.empty(0, 0, 1_400, 1_400);
        byte[] nothing = explored.toBytes();
        FogCalculator.Walk walk = new FogCalculator.Walk(List.of(new FogCalculator.Eye(700, 700, 8, 0)), null, null);

        long[] took = FogCalculator.explore(List.of(), List.of(), List.of(walk, walk), null, explored,
                SeenWalls.none(), Duration.ZERO);

        assertThat(took).containsExactly(0, 0);
        assertThat(explored.toBytes()).isEqualTo(nothing);
    }

    @Test
    void pastTheTimeGivenTheRestIsNotSeen_norLit() {
        wall(5, 0, 5, 20);
        lamp(8, 8, 4);
        eye(9, 9, 8, 0);
        FogGrid none = FogGrid.empty(0, 0, SIZE, SIZE);
        SeenWalls noWalls = SeenWalls.none();

        assertThat(FogCalculator.see(walls, objects, eyes, lamps, none, null, noWalls, Duration.ZERO,
                new FogCalculator.Memo())).as("all worked out").isFalse();
        assertThat(none.cardinality()).isZero();
        assertThat(noWalls.toBytes()).isEqualTo(SeenWalls.none().toBytes());
        assertThat(FogCalculator.lit(walls, objects, lamps, none, Duration.ZERO, new FogCalculator.Memo()))
                .containsExactly(FogGrid.Patch.NONE);

        FogGrid all = FogGrid.empty(0, 0, SIZE, SIZE);
        assertThat(FogCalculator.see(walls, objects, eyes, lamps, all, null, SeenWalls.none(), Duration.ofMinutes(1),
                new FogCalculator.Memo())).as("all worked out").isTrue();
        assertThat(all.cardinality()).isPositive();
    }
}
