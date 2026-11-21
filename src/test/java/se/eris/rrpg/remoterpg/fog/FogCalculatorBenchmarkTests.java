package se.eris.rrpg.remoterpg.fog;

import org.junit.jupiter.api.Test;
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
    /** About a second on a developer's computer; CI's are slower. */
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
            eyes.add(new FogCalculator.Eye(random.nextDouble() * SIZE, random.nextDouble() * SIZE, VISION));
        }
        FogGrid visible = FogGrid.empty(0, 0, SIZE, SIZE);

        long started = System.nanoTime();
        byte[] sight = assertTimeoutPreemptively(BUDGET,
                () -> FogCalculator.see(walls.stream().map(WallDto::from).toList(),
                        objects.stream().map(MapObjectDto::from).toList(), eyes, visible, SeenWalls.none()));
        System.out.printf("Fog of %d PCs among %d walls and %d objects: %d ms%n", PCS, WALLS, OBJECTS,
                (System.nanoTime() - started) / 1_000_000);

        assertThat(sight).isNotEmpty();
    }
}
