package se.eris.rrpg.remoterpg.fog;

import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.WallDto;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.function.Predicate;

import static se.eris.rrpg.remoterpg.domain.BoardGrid.SQUARE;

/**
 * What PCs see on a map, from its walls and objects: nothing but the calculation, so it can be tested and measured on
 * its own (see FogCalculatorBenchmarkTests). FogService loads what it needs, keeps the result and tells the clients.
 */
public final class FogCalculator {

    /** A PC that sees: where it stands, in map pixels, how far it sees, in squares, and how far of that in the dark. */
    public record Eye(double x, double y, int radiusSquares, int darkSquares) {

        public Eye(double x, double y, int radiusSquares) {
            this(x, y, radiusSquares, 0);
        }
    }

    /**
     * The PCs' fields of vision, encoded for the clients (see {@link Sights}): those they see all of, and, on a dark map,
     * those they see what is lit in (cut short at the last of that, see {@link Reach}).
     */
    public record Seen(byte[] sight, byte[] litSight) {
    }

    /** How far beside a wall a spot must be lit for the wall's face there to be. */
    private static final double BESIDE = 2;
    /** How closely a wall's face is looked at for where it is lit, in pixels. */
    private static final double FACE_STEP = 10;

    /**
     * The walls and objects that block or limit the PCs' view, as the calculation needs them: {@code all} is what blocks
     * it from a spot outside every object.
     */
    private record Scene(List<WallDto> blocking, List<double[]> outlines, Blockers all,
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
        return see(walls, objects, eyes, null, visible, seenWalls).sight();
    }

    /**
     * As {@link #see(List, List, List, FogGrid, SeenWalls)} on a map that is dark but for the {@code lamps}, or, when they
     * are null, not dark at all.
     */
    public static Seen see(List<WallDto> walls, List<MapObjectDto> objects, List<Eye> eyes, List<Lamp> lamps,
                           FogGrid visible, SeenWalls seenWalls) {
        Scene scene = scene(walls, objects);
        Set<Integer> seenObjects = new LinkedHashSet<>();
        List<Sights.View> views = new ArrayList<>();
        List<Sights.View> litViews = new ArrayList<>();
        Lit lit = lamps == null ? null : new Lit(lamps.stream()
                .map(lamp -> new Lit.Shining(lamp, shine(scene, lamp))).toList(), visible.emptied());
        for (Eye eye : eyes) {
            double radius = (double) eye.radiusSquares() * SQUARE;
            if (lit == null) {
                look(scene, eye.x(), eye.y(), radius, visible, seenWalls, seenObjects, views);
            } else {
                double dark = Math.min(radius, (double) eye.darkSquares() * SQUARE);
                if (dark > 0) {
                    look(scene, eye.x(), eye.y(), dark, visible, seenWalls, seenObjects, views);
                }
                lookAtLight(scene, lit, eye.x(), eye.y(), radius, visible, seenWalls, seenObjects, litViews);
            }
        }
        seeObjects(scene, seenObjects, visible, views);
        return new Seen(Sights.encode(views), lit == null ? null : Sights.encode(litViews));
    }

    /** The polygon each lamp shines on, within its radius; as {@link Visibility#sight} gives them. */
    public static List<double[]> shine(List<WallDto> walls, List<MapObjectDto> objects, List<Lamp> lamps) {
        Scene scene = scene(walls, objects);
        return lamps.stream().map(lamp -> shine(scene, lamp)).toList();
    }

    /** What blocks the view stops a light too, and darkness swallows it; an object it stands in or on does not. */
    private static double[] shine(Scene scene, Lamp lamp) {
        if (!lamp.shadows()) {
            return Visibility.polygon(lamp.x(), lamp.y(), lamp.radius(), List.of());
        }
        return Visibility.sight(lamp.x(), lamp.y(), lamp.radius(), blockers(scene, lamp.x(), lamp.y()).segments(),
                scene.darkness()).polygon();
    }

    private static Scene scene(List<WallDto> all, List<MapObjectDto> mapObjects) {
        List<WallDto> blocking = all.stream().filter(WallDto::blocksVision).toList();
        List<Segment> wallSegments = blocking.stream().map(WallDto::segment).toList();
        // Darkness hides itself as well as what lies behind it, so it never counts as an ordinary blocking object.
        List<double[]> outlines = mapObjects.stream()
                .filter(o -> o.blocksVision() && !o.darkness()).map(o -> o.outline(SQUARE)).toList();
        List<Visibility.Darkness> darkness = mapObjects.stream().filter(MapObjectDto::darkness)
                .map(o -> new Visibility.Darkness(o.outline(SQUARE), (double) o.visionLimit() * SQUARE)).toList();
        return new Scene(blocking, outlines, blockers(wallSegments, outlines, _ -> true), darkness);
    }

    /**
     * What a PC at ({@code x}, {@code y}) seeing {@code radius} pixels sees: added to {@code visible}, the walls it
     * looks at marked in {@code seenWalls}, the blocking objects it sees a side of added to {@code seenObjects}, and
     * its field of vision to {@code views}.
     */
    private static void look(Scene scene, double x, double y, double radius, FogGrid visible, SeenWalls seenWalls,
                             Set<Integer> seenObjects, List<Sights.View> views) {
        Blockers blockers = blockers(scene, x, y);
        // A line of sight reaches only as far into darkness as its vision limit, also from inside it.
        Visibility.Sight sight = Visibility.sight(x, y, radius, blockers.segments(), scene.darkness());
        visible.addPolygon(sight.polygon(), x, y, radius);
        List<WallDto> blocking = scene.blocking();
        for (Visibility.Glimpse glimpse : sight.glimpses()) {
            if (glimpse.wall() < blocking.size()) {
                WallDto wall = blocking.get(glimpse.wall());
                seenWalls.mark(wall.id(), wall.length(), glimpse.from(), glimpse.to());
            } else {
                seenObjects.add(blockers.objects().get(glimpse.wall() - blocking.size()));
            }
        }
        views.add(new Sights.View(x, y, radius, sight.polygon()));
    }

    /** What blocks the view from a spot: the walls, then the sides of the objects, with the object each is of. */
    private record Blockers(List<Segment> segments, List<Integer> objects) {
    }

    /** A PC standing on a blocking object looks out over it. */
    private static Blockers blockers(Scene scene, double x, double y) {
        List<double[]> outlines = scene.outlines();
        if (outlines.stream().noneMatch(outline -> Visibility.contains(outline, x, y))) {
            return scene.all();
        }
        return blockers(scene.all().segments().subList(0, scene.blocking().size()), outlines,
                outline -> !Visibility.contains(outline, x, y));
    }

    private static Blockers blockers(List<Segment> wallSegments, List<double[]> outlines, Predicate<double[]> blocks) {
        List<Segment> blockers = new ArrayList<>(wallSegments);
        List<Integer> blockerObjects = new ArrayList<>();
        for (int i = 0; i < outlines.size(); i++) {
            double[] outline = outlines.get(i);
            if (blocks.test(outline)) {
                int corners = outline.length / 2;
                for (int corner = 0; corner < corners; corner++) {
                    int next = (corner + 1) % corners;
                    blockers.add(new Segment(outline[2 * corner], outline[2 * corner + 1], outline[2 * next],
                            outline[2 * next + 1]));
                    blockerObjects.add(i);
                }
            }
        }
        return new Blockers(blockers, blockerObjects);
    }

    /** As {@link #look} for what is lit: the cells in view that are lit, and the faces in view that light falls on. */
    private static void lookAtLight(Scene scene, Lit lit, double x, double y, double radius, FogGrid visible,
                                    SeenWalls seenWalls, Set<Integer> seenObjects, List<Sights.View> views) {
        Blockers blockers = blockers(scene, x, y);
        Visibility.Sight sight = Visibility.sight(x, y, radius, blockers.segments(), scene.darkness());
        FogGrid seen = visible.emptied();
        seen.addPolygon(sight.polygon(), x, y, radius);
        seen.and(lit.cells());
        visible.or(seen);
        List<WallDto> blocking = scene.blocking();
        for (Visibility.Glimpse glimpse : sight.glimpses()) {
            Segment face = blockers.segments().get(glimpse.wall());
            for (double[] stretch : litStretches(face, glimpse.from(), glimpse.to(), lit, x, y)) {
                if (glimpse.wall() < blocking.size()) {
                    WallDto wall = blocking.get(glimpse.wall());
                    seenWalls.mark(wall.id(), wall.length(), stretch[0], stretch[1]);
                } else {
                    seenObjects.add(blockers.objects().get(glimpse.wall() - blocking.size()));
                }
            }
        }
        double[] cut = Reach.cut(sight.polygon(), x, y, radius, seen);
        if (cut.length > 0) {
            views.add(new Sights.View(x, y, radius, cut));
        }
    }

    /**
     * The stretches of a face, from {@code from} to {@code to} along it, that light falls on from the side the eye at
     * ({@code x}, {@code y}) looks from.
     */
    private static List<double[]> litStretches(Segment face, double from, double to, Lit lit, double x, double y) {
        double dx = face.x2() - face.x1();
        double dy = face.y2() - face.y1();
        double length = Math.hypot(dx, dy);
        double side = (x - face.x1()) * -dy + (y - face.y1()) * dx >= 0 ? BESIDE : -BESIDE;
        double nx = -dy / length * side;
        double ny = dx / length * side;
        int pieces = Math.max(1, (int) Math.ceil((to - from) * length / FACE_STEP));
        List<double[]> stretches = new ArrayList<>();
        double[] current = null;
        for (int piece = 0; piece < pieces; piece++) {
            double start = from + (to - from) * piece / pieces;
            double end = from + (to - from) * (piece + 1) / pieces;
            double[] middle = face.pointAt((start + end) / 2);
            if (!lit.at(middle[0] + nx, middle[1] + ny)) {
                current = null;
            } else if (current == null) {
                current = new double[]{start, end};
                stretches.add(current);
            } else {
                current[1] = end;
            }
        }
        return stretches;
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
