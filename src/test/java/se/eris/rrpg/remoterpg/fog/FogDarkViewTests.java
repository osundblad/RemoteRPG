package se.eris.rrpg.remoterpg.fog;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.WallDto;

import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import java.util.UUID;
import java.util.stream.LongStream;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * On a dark map a PC sees all of what lies within its dark vision, and what is lit as far as it sees: the same cells
 * and walls as a PC that sees only its dark vision on a map that is not dark, together with one on the dark map that
 * has no dark vision; on random maps of walls, pillars, darkness and lamps.
 *
 * <p>So the view within the dark vision is worked out to the dark vision's radius, not cut from the view as far as the
 * PC sees: the polygon of a view follows a curve (where darkness stops it, or where walls cross) from ray to ray, and
 * the rays cast depend on how far it reaches, so the cut one would differ in a few cells and wall pieces.
 */
class FogDarkViewTests {

    private static final UUID SESSION = UUID.randomUUID();
    private static final UUID MAP = UUID.randomUUID();
    private static final int SIZE = 40 * 70;

    static LongStream seeds() {
        return LongStream.rangeClosed(1, 60);
    }

    @ParameterizedTest
    @MethodSource("seeds")
    void theDarkViewIsWhatTheViewWithinDarkVisionAndTheLitViewMakeTogether(long seed) {
        Random random = new Random(seed);
        List<WallDto> walls = new ArrayList<>();
        for (int i = 0; i < 60; i++) {
            double x = random.nextDouble() * SIZE;
            double y = random.nextDouble() * SIZE;
            double angle = random.nextDouble() * Math.PI;
            double length = 35 + random.nextDouble() * 500;
            walls.add(WallDto.from(new Wall(SESSION, MAP, x, y, x + Math.cos(angle) * length,
                    y + Math.sin(angle) * length, WallKind.WALL)));
        }
        List<MapObjectDto> objects = new ArrayList<>();
        for (int i = 0; i < 12; i++) {
            MapObject object = new MapObject(SESSION, MAP, "Thing", null, random.nextDouble() * SIZE,
                    random.nextDouble() * SIZE, 1 + random.nextInt(3), 1 + random.nextInt(3), i);
            if (i % 3 == 0) {
                object.setVisionLimit(random.nextInt(3));
            } else {
                object.setBlocksVision(true);
            }
            objects.add(MapObjectDto.from(object));
        }
        List<Lamp> lamps = new ArrayList<>();
        for (int i = 0; i < 15; i++) {
            lamps.add(new Lamp(random.nextDouble() * SIZE, random.nextDouble() * SIZE, (2 + random.nextInt(6)) * 70,
                    random.nextBoolean()));
        }
        List<FogCalculator.Eye> eyes = new ArrayList<>();
        List<FogCalculator.Eye> darkVision = new ArrayList<>();
        List<FogCalculator.Eye> blind = new ArrayList<>();
        for (int i = 0; i < 8; i++) {
            double x = random.nextDouble() * SIZE;
            double y = random.nextDouble() * SIZE;
            int radius = 3 + random.nextInt(15);
            int dark = random.nextInt(radius + 3);
            eyes.add(new FogCalculator.Eye(x, y, radius, dark));
            darkVision.add(new FogCalculator.Eye(x, y, Math.min(radius, dark), 0));
            blind.add(new FogCalculator.Eye(x, y, radius, 0));
        }

        FogGrid darkMap = FogGrid.empty(0, 0, SIZE, SIZE);
        SeenWalls darkMapWalls = SeenWalls.none();
        FogCalculator.see(walls, objects, eyes, lamps, darkMap, darkMapWalls);

        FogGrid inParts = FogGrid.empty(0, 0, SIZE, SIZE);
        SeenWalls inPartsWalls = SeenWalls.none();
        FogCalculator.see(walls, objects, darkVision.stream().filter(eye -> eye.radiusSquares() > 0).toList(), null,
                inParts, inPartsWalls);
        FogCalculator.see(walls, objects, blind, lamps, inParts, inPartsWalls);

        assertThat(darkMap.toBytes()).isEqualTo(inParts.toBytes());
        assertThat(darkMapWalls.toBytes()).isEqualTo(inPartsWalls.toBytes());
    }
}
