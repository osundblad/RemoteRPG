package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import se.eris.rrpg.remoterpg.domain.GridShape;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.dto.FloorDto;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.fog.FogGrid;
import se.eris.rrpg.remoterpg.fog.SeenWalls;

import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import java.util.UUID;
import java.util.function.BiPredicate;
import java.util.function.Function;
import java.util.function.UnaryOperator;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * What the players gain and lose of drawings, objects and floors when the fog changes is worked out with less asked
 * when what is explored stayed the same or only grew ({@link FogContext#exploredSince}): here against asking every
 * thing in both fogs, on random boards.
 */
class FogChangeTests {

    private static final int SIZE = 1400;
    private static final UUID SESSION = UUID.randomUUID();
    private static final UUID MAP = UUID.randomUUID();

    private static final BiPredicate<FogContext, StrokeDto> STROKE_KNOWN =
            (fog, stroke) -> fog.strokeVisible(stroke.playerDrawn(), stroke.points());

    private static FogContext fog(FogGrid explored) {
        return new FogContext(true, explored.emptied(), explored, SeenWalls.none(), "", null, GridShape.SQUARES);
    }

    /** Explores a few random rooms. */
    private static void explore(FogGrid grid, Random random, int rooms) {
        for (int i = 0; i < rooms; i++) {
            double x = random.nextInt(SIZE);
            double y = random.nextInt(SIZE);
            double w = 30 + random.nextInt(300);
            double h = 30 + random.nextInt(300);
            grid.addPolygon(new double[]{x, y, x + w, y, x + w, y + h, x, y + h}, x + w / 2, y + h / 2, w + h);
        }
    }

    private static List<StrokeDto> strokes(Random random) {
        List<StrokeDto> strokes = new ArrayList<>();
        for (int i = 0; i < 150; i++) {
            int points = 1 + random.nextInt(6);
            double[] line = new double[points * 2];
            double x = random.nextInt(SIZE);
            double y = random.nextInt(SIZE);
            for (int p = 0; p < points; p++) {
                x += random.nextInt(200) - 100;
                y += random.nextInt(200) - 100;
                line[2 * p] = x;
                line[2 * p + 1] = y;
            }
            strokes.add(new StrokeDto(UUID.randomUUID(), "#000000", 3, line, false, null));
        }
        return strokes;
    }

    private static List<MapObjectDto> objects(Random random) {
        List<MapObjectDto> objects = new ArrayList<>();
        for (int i = 0; i < 150; i++) {
            MapObject object = new MapObject(SESSION, MAP, "Thing", null, random.nextInt(SIZE), random.nextInt(SIZE),
                    1 + random.nextInt(4), 1 + random.nextInt(4), i);
            object.setRevealed(i % 5 != 0);
            if (i % 3 == 0) {
                object.setVisionLimit(1); // darkness, known by its edge too
            }
            objects.add(MapObjectDto.from(object));
        }
        return objects;
    }

    private static List<FloorDto> floors(Random random) {
        List<FloorDto> floors = new ArrayList<>();
        for (int i = 0; i < 150; i++) {
            double x = random.nextInt(SIZE);
            double y = random.nextInt(SIZE);
            // Some too thin or too small to have a fog cell well inside them
            double w = i % 4 == 0 ? 3 + random.nextInt(20) : 20 + random.nextInt(300);
            double h = i % 7 == 0 ? 3 + random.nextInt(20) : 20 + random.nextInt(300);
            floors.add(new FloorDto(UUID.randomUUID(), "Floor", new double[]{x, y, x + w, y, x + w, y + h, x, y + h},
                    UUID.randomUUID(), 1, 0, 0, 0, 0, 1, i));
        }
        return floors;
    }

    /** As asking every thing in both fogs gives it. */
    private static <T> FogService.Change<T> asked(List<T> things, FogContext before, FogContext after,
                                                  BiPredicate<FogContext, T> known, Function<T, UUID> id) {
        return FogService.change(things, before, after, known, UnaryOperator.identity(), id,
                FogContext.Explored.OTHER);
    }

    private static <T> void assertSameChange(List<T> things, FogContext before, FogContext after,
                                             BiPredicate<FogContext, T> known, Function<T, UUID> id) {
        FogService.Change<T> change = FogService.change(things, before, after, known, UnaryOperator.identity(), id,
                after.exploredSince(before));

        assertThat(change).isEqualTo(asked(things, before, after, known, id));
    }

    private static void assertSameChanges(Random random, FogContext before, FogContext after) {
        assertSameChange(strokes(random), before, after, STROKE_KNOWN, StrokeDto::id);
        assertSameChange(objects(random), before, after, FogContext::objectVisible, MapObjectDto::id);
        assertSameChange(floors(random), before, after, FogContext::floorVisible, FloorDto::id);
    }

    @ParameterizedTest
    @ValueSource(longs = {1, 2, 3, 4, 5, 6, 7, 8})
    void whenMoreIsExplored_thePlayersGainWhatAskingEveryThingTwiceGives_andLoseNothing(long seed) {
        Random random = new Random(seed);
        FogGrid explored = FogGrid.empty(0, 0, SIZE, SIZE);
        explore(explored, random, 4);
        FogContext before = fog(explored.copy());
        explore(explored, random, 1 + random.nextInt(4));
        FogContext after = fog(explored);
        assertThat(after.exploredSince(before)).isEqualTo(FogContext.Explored.MORE);

        assertSameChanges(random, before, after);
        List<StrokeDto> strokes = strokes(random);
        assertThat(asked(strokes, before, after, STROKE_KNOWN, StrokeDto::id).hidden()).isEmpty();
        assertThat(asked(strokes, before, after, STROKE_KNOWN, StrokeDto::id).revealed()).isNotEmpty();
        List<FloorDto> floors = floors(random);
        assertThat(asked(floors, before, after, FogContext::floorVisible, FloorDto::id).hidden()).isEmpty();
        assertThat(asked(floors, before, after, FogContext::floorVisible, FloorDto::id).revealed()).isNotEmpty();
        List<MapObjectDto> objects = objects(random);
        assertThat(asked(objects, before, after, FogContext::objectVisible, MapObjectDto::id).hidden()).isEmpty();
    }

    @ParameterizedTest
    @ValueSource(longs = {1, 2, 3, 4})
    void whenTheSameIsExplored_thePlayersGainAndLoseNothing_whateverTheySeeNow(long seed) {
        Random random = new Random(seed);
        FogGrid explored = FogGrid.empty(0, 0, SIZE, SIZE);
        explore(explored, random, 5);
        FogGrid visible = explored.emptied();
        explore(visible, random, 2);
        FogContext before = fog(explored.copy());
        // The PCs moved about where they had been: they see other cells, and have explored the same
        FogContext after = new FogContext(true, visible, explored, SeenWalls.none(), "sight", null,
                GridShape.SQUARES);
        assertThat(after.exploredSince(before)).isEqualTo(FogContext.Explored.SAME);

        assertSameChanges(random, before, after);
        assertThat(asked(strokes(random), before, after, STROKE_KNOWN, StrokeDto::id))
                .isEqualTo(new FogService.Change<>(List.of(), List.of()));
    }

    /** Exploration started over, or a board that changed its size: everything is asked, as before. */
    @ParameterizedTest
    @ValueSource(longs = {1, 2, 3, 4})
    void whenWhatIsExploredIsNeitherTheSameNorMore_everyThingIsAskedInBothFogs(long seed) {
        Random random = new Random(seed);
        FogGrid was = FogGrid.empty(0, 0, SIZE, SIZE);
        explore(was, random, 5);
        FogGrid now = FogGrid.empty(0, 0, SIZE, SIZE);
        explore(now, random, 5);
        FogContext before = fog(was);
        FogContext after = fog(now);
        assertThat(after.exploredSince(before)).isEqualTo(FogContext.Explored.OTHER);

        assertSameChanges(random, before, after);
        List<StrokeDto> strokes = strokes(random);
        assertThat(asked(strokes, before, after, STROKE_KNOWN, StrokeDto::id).hidden()).isNotEmpty();
    }

    @Test
    void fogTurnedOnOrOffAsksEveryThing_andNoFogBeforeOrAfterChangesNothing() {
        Random random = new Random(9);
        FogGrid explored = FogGrid.empty(0, 0, SIZE, SIZE);
        explore(explored, random, 3);
        FogContext fog = fog(explored);
        FogContext none = FogContext.disabled();

        assertThat(fog.exploredSince(none)).isEqualTo(FogContext.Explored.OTHER);
        assertThat(none.exploredSince(fog)).isEqualTo(FogContext.Explored.OTHER);
        assertThat(none.exploredSince(none)).isEqualTo(FogContext.Explored.SAME);
        assertSameChanges(random, none, fog);
        assertSameChanges(random, fog, none);
        assertSameChanges(random, none, none);
        // Turning the fog on hides what is unexplored, and turning it off shows it
        List<StrokeDto> strokes = strokes(random);
        assertThat(asked(strokes, none, fog, STROKE_KNOWN, StrokeDto::id).hidden()).isNotEmpty();
        assertThat(asked(strokes, fog, none, STROKE_KNOWN, StrokeDto::id).revealed()).isNotEmpty();
    }

    @Test
    void aBoardOfAnotherSizeOrPlaceIsNeitherTheSameNorMore() {
        FogGrid explored = FogGrid.empty(0, 0, SIZE, SIZE);
        explore(explored, new Random(3), 3);

        assertThat(fog(explored.movedTo(0, 0, SIZE + 140, SIZE)).exploredSince(fog(explored)))
                .isEqualTo(FogContext.Explored.OTHER);
        assertThat(fog(explored.movedTo(-140, 0, SIZE, SIZE)).exploredSince(fog(explored)))
                .isEqualTo(FogContext.Explored.OTHER);
        assertThat(fog(explored.copy()).exploredSince(fog(explored))).isEqualTo(FogContext.Explored.SAME);
    }
}
