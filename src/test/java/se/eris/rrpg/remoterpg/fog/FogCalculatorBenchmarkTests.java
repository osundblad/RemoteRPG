package se.eris.rrpg.remoterpg.fog;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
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
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;

/**
 * How long the fog of war takes on a map at the limits the server allows (BoardValidation and MapService): the largest
 * board, the most walls and objects, and the most PCs, each seeing as far as a PC can. A recalculation runs after every
 * PC move on such a map, so this guards against making it slower by far; the budget is several times what it takes.
 */
class FogCalculatorBenchmarkTests {

    private static final int SIZE = 20_000;
    private static final int WALLS = 2_000;
    private static final int OBJECTS = 500;
    private static final int PCS = 500;
    private static final int VISION = 30;
    /** About a quarter of a second on a developer's computer; CI's are slower. */
    private static final Duration BUDGET = Duration.ofSeconds(10);

    @Test
    void aMapAtTheLimitsIsCalculatedWithinTheBudget() {
        Random random = new Random(42);
        UUID session = UUID.randomUUID();
        UUID map = UUID.randomUUID();
        List<Wall> walls = new ArrayList<>();
        for (int i = 0; i < WALLS; i++) {
            double x = random.nextDouble() * SIZE;
            double y = random.nextDouble() * SIZE;
            double angle = random.nextDouble() * Math.PI;
            double length = 70 + random.nextDouble() * 630;
            walls.add(new Wall(session, map, x, y, x + Math.cos(angle) * length, y + Math.sin(angle) * length,
                    WallKind.WALL));
        }
        List<MapObject> objects = new ArrayList<>();
        for (int i = 0; i < OBJECTS; i++) {
            MapObject object = new MapObject(session, map, "Pillar", null, random.nextDouble() * SIZE,
                    random.nextDouble() * SIZE, 1 + random.nextInt(3), 1 + random.nextInt(3), i);
            object.setBlocksVision(true);
            objects.add(object);
        }
        List<FogCalculator.Eye> eyes = new ArrayList<>();
        for (int i = 0; i < PCS; i++) {
            eyes.add(new FogCalculator.Eye(random.nextDouble() * SIZE, random.nextDouble() * SIZE, VISION, 0));
        }
        FogGrid visible = FogGrid.empty(0, 0, SIZE, SIZE);

        long started = System.nanoTime();
        assertTimeoutPreemptively(BUDGET,
                () -> FogCalculator.see(walls.stream().map(WallDto::from).toList(),
                        objects.stream().map(MapObjectDto::from).toList(), eyes, null, visible, SeenWalls.none()));
        System.out.printf("Fog of %d PCs among %d walls and %d objects: %d ms%n", PCS, WALLS, OBJECTS,
                (System.nanoTime() - started) / 1_000_000);

        assertThat(visible.cardinality()).isPositive();
    }

    /** As many lines as a map may have, all in caves drawn freehand close together, and a party of PCs in them. */
    @Test
    void aMapFullOfCavesIsCalculatedWithinTheBudget() {
        int corners = 50;
        List<WallDto> caves = new ArrayList<>();
        Random random = new Random(3);
        for (int cave = 0; cave < WALLS / corners; cave++) {
            double[] x = new double[corners + 1];
            double[] y = new double[corners + 1];
            for (int i = 0; i < corners; i++) {
                double angle = 2 * Math.PI * i / corners;
                double radius = 220 + random.nextInt(60);
                x[i] = 400 + 600 * (cave % 8) + Math.cos(angle) * radius;
                y[i] = 400 + 600 * (cave / 8) + Math.sin(angle) * radius;
            }
            List<Double> bends = new ArrayList<>();
            for (int i = 1; i < corners - 1; i++) { // a way out is left between the last corner and the first
                bends.add(x[i]);
                bends.add(y[i]);
            }
            caves.add(new WallDto(UUID.randomUUID(), x[0], y[0], x[corners - 1], y[corners - 1], WallKind.WALL, false,
                    false, null, null, null, bends, null));
        }
        List<FogCalculator.Eye> eyes = new ArrayList<>();
        for (int i = 0; i < 8; i++) {
            eyes.add(new FogCalculator.Eye(400 + 600 * i, 700, VISION, 0)); // between the caves
        }
        FogGrid visible = FogGrid.empty(0, 0, 4900, 3200);

        for (int round = 0; round < 3; round++) {
            long started = System.nanoTime();
            assertTimeoutPreemptively(BUDGET,
                    () -> FogCalculator.see(caves, List.of(), eyes, null, visible, SeenWalls.none()));
            System.out.printf("Fog of %d PCs among %d caves of %d lines: %d ms%n", eyes.size(), caves.size(),
                    corners - 1, (System.nanoTime() - started) / 1_000_000);
        }

        assertThat(visible.cardinality()).isPositive();
    }

    /** Every wall passes the spot where the PCs stand, so each is in nearly every direction: some 50 times what it takes. */
    @Test
    void manyPcsWhereAllTheWallsMeetAreCalculatedWithinTheBudget() {
        Random random = new Random(7);
        UUID session = UUID.randomUUID();
        UUID map = UUID.randomUUID();
        List<WallDto> walls = new ArrayList<>();
        for (int i = 0; i < WALLS; i++) {
            double angle = i * Math.PI / WALLS;
            walls.add(WallDto.from(new Wall(session, map, 7000 - 30 * Math.cos(angle), 7000 - 30 * Math.sin(angle),
                    7000 + 30 * Math.cos(angle), 7000 + 30 * Math.sin(angle), WallKind.WALL)));
        }
        List<FogCalculator.Eye> eyes = new ArrayList<>();
        for (int i = 0; i < PCS; i++) {
            eyes.add(new FogCalculator.Eye(7000 + random.nextDouble() / 2, 7000 + random.nextDouble() / 2, VISION, 0));
        }
        FogGrid visible = FogGrid.empty(0, 0, SIZE, SIZE);

        assertTimeoutPreemptively(BUDGET,
                () -> FogCalculator.see(walls, List.of(), eyes, null, visible, SeenWalls.none()));
    }

    /** A dark map with more lights than any has, on walls at the limit, and a party of PCs: some 40 ms, less once warm. */
    @Test
    void aDarkMapWithManyLightsIsCalculatedWithinTheBudget() {
        Random random = new Random(42);
        List<WallDto> walls = new ArrayList<>();
        for (int i = 0; i < WALLS; i++) {
            double x = random.nextDouble() * 7_000;
            double y = random.nextDouble() * 7_000;
            double angle = random.nextDouble() * Math.PI;
            walls.add(WallDto.from(new Wall(UUID.randomUUID(), UUID.randomUUID(), x, y, x + Math.cos(angle) * 200,
                    y + Math.sin(angle) * 200, WallKind.WALL)));
        }
        List<Lamp> lamps = new ArrayList<>();
        for (int i = 0; i < 200; i++) {
            lamps.add(new Lamp(random.nextDouble() * 7_000, random.nextDouble() * 7_000, 6 * 70, true));
        }
        List<FogCalculator.Eye> eyes = new ArrayList<>();
        for (int i = 0; i < 6; i++) {
            eyes.add(new FogCalculator.Eye(random.nextDouble() * 7_000, random.nextDouble() * 7_000, VISION, 4));
        }
        FogGrid visible = FogGrid.empty(0, 0, 7_000, 7_000);

        long started = System.nanoTime();
        assertTimeoutPreemptively(BUDGET,
                () -> FogCalculator.see(walls, List.of(), eyes, lamps, visible, SeenWalls.none()));
        System.out.printf("Light of %d lamps among %d walls for %d PCs: %d ms%n", lamps.size(), WALLS, eyes.size(),
                (System.nanoTime() - started) / 1_000_000);

        assertThat(visible.cardinality()).isPositive();
    }

    /**
     * As many spots on the ways of PCs as one recalculation looks round from (PassedWays.MAX_SPOTS), on a dark map of the
     * largest size with the most walls, by the light the PC carries: the campaign waits for it, so it must stay short.
     */
    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void theWaysOfOneRecalculationAreExploredWithinTheBudget(boolean dark) {
        Random random = new Random(42);
        List<WallDto> walls = new ArrayList<>();
        for (int i = 0; i < WALLS; i++) {
            double x = random.nextDouble() * SIZE;
            double y = random.nextDouble() * SIZE;
            double angle = random.nextDouble() * Math.PI;
            walls.add(WallDto.from(new Wall(UUID.randomUUID(), UUID.randomUUID(), x, y, x + Math.cos(angle) * 400,
                    y + Math.sin(angle) * 400, WallKind.WALL)));
        }
        List<FogCalculator.Eye> eyes = new ArrayList<>();
        for (int i = 0; i < 200; i++) {
            eyes.add(new FogCalculator.Eye(1_000 + 35 * i, SIZE / 2.0, VISION, 0));
        }
        FogGrid explored = FogGrid.empty(0, 0, SIZE, SIZE);

        long started = System.nanoTime();
        assertTimeoutPreemptively(BUDGET, () -> FogCalculator.explore(walls, List.of(),
                List.of(new FogCalculator.Walk(eyes, dark ? new Lamp(0, 0, 700, true) : null, null)),
                dark ? List.of() : null, explored, SeenWalls.none(), BUDGET));
        System.out.printf("Ways of %d spots, dark %s: %d ms%n", eyes.size(), dark,
                (System.nanoTime() - started) / 1_000_000);

        assertThat(explored.at(8_000, SIZE / 2.0)).isTrue();
    }

    /** As many short ways as wait at once, each by a PC with a light of its own, or one long way, on a dense dark map. */
    @ParameterizedTest
    @CsvSource({"16, 2", "1, 200"})
    void waysAmongManyLampsAreExploredWithinTheBudget(int ways, int spots) {
        Random random = new Random(42);
        List<WallDto> walls = new ArrayList<>();
        for (int i = 0; i < WALLS; i++) {
            double x = random.nextDouble() * 7_000;
            double y = random.nextDouble() * 7_000;
            double angle = random.nextDouble() * Math.PI;
            walls.add(WallDto.from(new Wall(UUID.randomUUID(), UUID.randomUUID(), x, y, x + Math.cos(angle) * 200,
                    y + Math.sin(angle) * 200, WallKind.WALL)));
        }
        List<Lamp> lamps = new ArrayList<>();
        for (int i = 0; i < 200; i++) {
            lamps.add(new Lamp(random.nextDouble() * 7_000, random.nextDouble() * 7_000, 6 * 70, true));
        }
        List<FogCalculator.Walk> walks = new ArrayList<>();
        for (int way = 0; way < ways; way++) {
            List<FogCalculator.Eye> eyes = new ArrayList<>();
            for (int i = 0; i < spots; i++) {
                eyes.add(new FogCalculator.Eye(500 + 15 * i, 500 + 180 * way, VISION, 6));
            }
            walks.add(new FogCalculator.Walk(eyes, lamps.get(way), lamps.get(way)));
        }
        FogGrid explored = FogGrid.empty(0, 0, 7_000, 7_000);

        long started = System.nanoTime();
        assertTimeoutPreemptively(BUDGET,
                () -> FogCalculator.explore(walls, List.of(), walks, lamps, explored, SeenWalls.none(), BUDGET));
        System.out.printf("%d ways of %d spots among %d lamps: %d ms%n", ways, spots, lamps.size(),
                (System.nanoTime() - started) / 1_000_000);

        assertThat(explored.at(505, 505)).isTrue();
    }

    /** By strong lights among the most walls a spot takes longest: the time given ends the exploring, not the spots. */
    @Test
    void waysByStrongLightsAmongTheMostWallsEndWithTheTimeGiven() {
        Random random = new Random(42);
        List<WallDto> walls = new ArrayList<>();
        for (int i = 0; i < WALLS; i++) {
            double x = random.nextDouble() * 7_000;
            double y = random.nextDouble() * 7_000;
            double angle = random.nextDouble() * Math.PI;
            walls.add(WallDto.from(new Wall(UUID.randomUUID(), UUID.randomUUID(), x, y, x + Math.cos(angle) * 100,
                    y + Math.sin(angle) * 100, WallKind.WALL)));
        }
        Lamp carried = new Lamp(3_500, 3_500, 30 * 70, true);
        List<Lamp> lamps = new ArrayList<>(List.of(carried));
        for (int i = 0; i < 9; i++) {
            lamps.add(new Lamp(1_750 + random.nextDouble() * 3_500, 1_750 + random.nextDouble() * 3_500, 30 * 70, true));
        }
        List<FogCalculator.Eye> eyes = new ArrayList<>();
        for (int i = 0; i < 100_000; i++) {
            eyes.add(new FogCalculator.Eye(1_750 + i * 0.035, 3_503, 30, 0));
        }
        FogGrid explored = FogGrid.empty(0, 0, 7_000, 7_000);

        long[] took = assertTimeoutPreemptively(BUDGET, () -> FogCalculator.explore(walls, List.of(),
                List.of(new FogCalculator.Walk(eyes, carried, carried)), lamps, explored, SeenWalls.none(),
                Duration.ofMillis(200)));
        System.out.printf("Ways by strong lights, given 200 ms: %d ms%n", took[0] / 1_000_000);

        assertThat(Duration.ofNanos(took[0])).isGreaterThanOrEqualTo(Duration.ofMillis(200));
        assertThat(explored.at(1_755, 3_503)).isTrue();
    }
}
