package se.eris.rrpg.remoterpg.fog;

import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.WallDto;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

import static se.eris.rrpg.remoterpg.domain.BoardGrid.SQUARE;

/**
 * What PCs see on a map, from its walls and objects: nothing but the calculation, so it can be tested and measured on
 * its own (see FogCalculatorBenchmarkTests). FogService loads what it needs, keeps the result and tells the clients.
 */
public final class FogCalculator {

    /** A PC that sees: where it stands, in map pixels, and how far it sees, in squares. */
    public record Eye(double x, double y, int radiusSquares) {
    }

    /** The walls and objects that block or limit the PCs' view, as the calculation needs them. */
    private record Scene(List<WallDto> blocking, List<Segment> wallSegments, List<double[]> outlines,
                         List<Visibility.Darkness> darkness) {
    }

    private FogCalculator() {
    }

    /**
     * Adds what the eyes see to {@code visible} and marks the walls they look at in {@code seenWalls}; returns their
     * fields of vision, encoded for the clients (see {@link Sights}).
     */
    public static byte[] see(List<WallDto> walls, List<MapObjectDto> objects, List<Eye> eyes, FogGrid visible,
                             SeenWalls seenWalls) {
        Scene scene = scene(walls, objects);
        Set<Integer> seenObjects = new LinkedHashSet<>();
        List<Sights.View> views = new ArrayList<>();
        for (Eye eye : eyes) {
            look(scene, eye.x(), eye.y(), (double) eye.radiusSquares() * SQUARE, visible, seenWalls, seenObjects,
                    views);
        }
        seeObjects(scene, seenObjects, visible, views);
        return Sights.encode(views);
    }

    private static Scene scene(List<WallDto> all, List<MapObjectDto> mapObjects) {
        List<WallDto> blocking = all.stream().filter(WallDto::blocksVision).toList();
        List<Segment> wallSegments = blocking.stream().map(WallDto::segment).toList();
        // Darkness hides itself as well as what lies behind it, so it never counts as an ordinary blocking object.
        List<double[]> outlines = mapObjects.stream()
                .filter(o -> o.blocksVision() && !o.darkness()).map(o -> o.outline(SQUARE)).toList();
        List<Visibility.Darkness> darkness = mapObjects.stream().filter(MapObjectDto::darkness)
                .map(o -> new Visibility.Darkness(o.outline(SQUARE), (double) o.visionLimit() * SQUARE)).toList();
        return new Scene(blocking, wallSegments, outlines, darkness);
    }

    /**
     * What a PC at ({@code x}, {@code y}) seeing {@code radius} pixels sees: added to {@code visible}, the walls it
     * looks at marked in {@code seenWalls}, the blocking objects it sees a side of added to {@code seenObjects}, and
     * its field of vision to {@code views}.
     */
    private static void look(Scene scene, double x, double y, double radius, FogGrid visible, SeenWalls seenWalls,
                             Set<Integer> seenObjects, List<Sights.View> views) {
        // A PC standing on a blocking object looks out over it.
        List<Segment> blockers = new ArrayList<>(scene.wallSegments());
        List<Integer> blockerObjects = new ArrayList<>();
        for (int i = 0; i < scene.outlines().size(); i++) {
            double[] outline = scene.outlines().get(i);
            if (!Visibility.contains(outline, x, y)) {
                int corners = outline.length / 2;
                for (int corner = 0; corner < corners; corner++) {
                    int next = (corner + 1) % corners;
                    blockers.add(new Segment(outline[2 * corner], outline[2 * corner + 1], outline[2 * next],
                            outline[2 * next + 1]));
                    blockerObjects.add(i);
                }
            }
        }
        // A line of sight reaches only as far into darkness as its vision limit, also from inside it.
        Visibility.Sight sight = Visibility.sight(x, y, radius, blockers, scene.darkness());
        visible.addPolygon(sight.polygon(), x, y, radius);
        List<WallDto> blocking = scene.blocking();
        for (Visibility.Glimpse glimpse : sight.glimpses()) {
            if (glimpse.wall() < blocking.size()) {
                WallDto wall = blocking.get(glimpse.wall());
                seenWalls.mark(wall.id(), wall.length(), glimpse.from(), glimpse.to());
            } else {
                seenObjects.add(blockerObjects.get(glimpse.wall() - blocking.size()));
            }
        }
        views.add(new Sights.View(x, y, radius, sight.polygon()));
    }

    /** A blocking object hides what lies behind it, not itself: once a PC sees one of its sides, all of it is in view. */
    private static void seeObjects(Scene scene, Set<Integer> seenObjects, FogGrid visible, List<Sights.View> views) {
        for (int i : seenObjects) {
            double[] outline = scene.outlines().get(i);
            int corners = outline.length / 2;
            double cx = 0;
            double cy = 0;
            for (int corner = 0; corner < corners; corner++) {
                cx += outline[2 * corner] / corners;
                cy += outline[2 * corner + 1] / corners;
            }
            double reach = 0;
            for (int corner = 0; corner < corners; corner++) {
                reach = Math.max(reach, Math.hypot(outline[2 * corner] - cx, outline[2 * corner + 1] - cy));
            }
            visible.addPolygon(outline, cx, cy, reach);
            views.add(new Sights.View(cx, cy, reach, outline));
        }
    }
}
