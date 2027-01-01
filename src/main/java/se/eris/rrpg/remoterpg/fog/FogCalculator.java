package se.eris.rrpg.remoterpg.fog;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.WallDto;

import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Predicate;
import java.util.function.Supplier;

import static se.eris.rrpg.remoterpg.domain.BoardGrid.SQUARE;

/**
 * What PCs see on a map, from its walls and objects: nothing but the calculation, so it can be tested and measured on
 * its own (see FogCalculatorBenchmarkTests). FogService loads what it needs, keeps the result and tells the clients.
 */
public final class FogCalculator {

    /** A PC that sees: where it stands, in map pixels, how far it sees, in squares, and how far of that in the dark. */
    public record Eye(double x, double y, double radiusSquares, double darkSquares) {
    }

    /** How far beside a wall a spot must be lit for the wall's face there to be. */
    private static final double BESIDE = 2;
    /** How closely a wall's face is looked at for where it is lit, in pixels. */
    private static final double FACE_STEP = 10;
    /** As long as it takes. */
    public static final Duration NO_LIMIT = Duration.ofDays(1);

    /** When a calculation is to end, whatever is left of it. */
    private record Deadline(long began, long most) {

        static Deadline in(Duration most) {
            return new Deadline(System.nanoTime(), most.toNanos());
        }

        /** With half the time this one had from the start: for what the rest needs first. */
        Deadline half() {
            return new Deadline(began, most / 2);
        }

        boolean passed() {
            return System.nanoTime() - began >= most;
        }
    }

    /**
     * One straight line of a wall, and the number its pieces start at among those of the whole wall (see
     * {@link SeenWalls}).
     */
    private record WallLine(UUID wall, Segment line, int firstPiece) {
    }

    /**
     * The walls and objects that block or limit the PCs' view, as the calculation needs them: {@code all} is what blocks
     * it from a spot outside every object, and {@code darkSides} the sides of the darknesses.
     */
    private record Scene(List<WallLine> blocking, List<double[]> outlines, Blockers all,
                         List<Visibility.Darkness> darkness, List<Segment> darkSides, Kept kept) {
    }

    /**
     * What was worked out of a map's walls and objects, kept from one calculation to the next: what blocks the view, and
     * the fields of vision from where the PCs stand and the lamps shine. Those depend on the walls, the objects and
     * the spot alone, so a PC that moves leaves the other PCs' and the lamps' as they were, and a recalculation works
     * out the one that is new. It holds for the very lists of walls and objects it was last asked with, which are never
     * changed (see {@code MapItemsCache}): asked with other lists, after a wall or an object of the map changed, it
     * starts anew. Any thread may use it.
     */
    public static final class Memo {

        private @Nullable List<WallDto> walls;
        private @Nullable List<MapObjectDto> objects;
        private @Nullable Scene scene;

        private synchronized Scene scene(List<WallDto> walls, List<MapObjectDto> objects) {
            if (scene == null || this.walls != walls || this.objects != objects) {
                scene = FogCalculator.scene(walls, objects);
                this.walls = walls;
                this.objects = objects;
            }
            return scene;
        }

        /** How many fields of vision it has worked out, of those it was asked to keep. */
        public synchronized int workedOut() {
            return scene == null ? 0 : scene.kept().workedOut();
        }

        /** How many fields of vision it keeps. */
        synchronized int kept() {
            return scene == null ? 0 : scene.kept().size();
        }

        /** How many numbers the fields of vision it keeps hold (see {@link Kept#MOST_NUMBERS}). */
        synchronized int keptNumbers() {
            return scene == null ? 0 : scene.kept().numbers();
        }
    }

    /**
     * The fields of vision kept for a scene, by where they are from and how far they reach: the last ones asked for,
     * as many as fit in what a map may keep. Most are small, a few hundred numbers; one into darkness, or among very
     * many walls, can be thousands, so they are counted by what they hold and not one by one.
     */
    private static final class Kept {

        /**
         * How many are kept at most, when they are small enough: as many as a map may have tokens, their lights, and
         * objects that shine.
         */
        static final int MOST = 1500;
        /** How many numbers they hold together at most, about a megabyte; one that holds more is not kept. */
        static final int MOST_NUMBERS = 1 << 17;

        private record From(double x, double y, double radius) {
        }

        /** In the order they were last asked for, the longest ago first. */
        private final Map<From, Visibility.Sight> sights = new LinkedHashMap<>(16, 0.75f, true);
        private int numbers;
        private int workedOut;

        /** The field of vision from the spot, as {@code work} gives it when it is not kept. */
        Visibility.Sight sight(double x, double y, double radius, Supplier<Visibility.Sight> work) {
            From from = new From(x, y, radius);
            synchronized (sights) {
                Visibility.Sight kept = sights.get(from);
                if (kept != null) {
                    return kept;
                }
            }
            // Outside the lock: two that ask for the same at once both work it out, to the same.
            Visibility.Sight sight = work.get();
            synchronized (sights) {
                workedOut++;
                keep(from, sight);
            }
            return sight;
        }

        private void keep(From from, Visibility.Sight sight) {
            int size = numbers(sight);
            if (size > MOST_NUMBERS) {
                return;
            }
            Visibility.Sight before = sights.put(from, sight);
            numbers += size - (before == null ? 0 : numbers(before));
            Iterator<Visibility.Sight> eldest = sights.values().iterator();
            while (sights.size() > MOST || numbers > MOST_NUMBERS) {
                numbers -= numbers(eldest.next());
                eldest.remove();
            }
        }

        /** How many numbers a field of vision holds: its polygon, and about five for each stretch of wall in view. */
        private static int numbers(Visibility.Sight sight) {
            return sight.polygon().length + 5 * sight.glimpses().size();
        }

        int workedOut() {
            synchronized (sights) {
                return workedOut;
            }
        }

        int size() {
            synchronized (sights) {
                return sights.size();
            }
        }

        int numbers() {
            synchronized (sights) {
                return numbers;
            }
        }
    }

    private FogCalculator() {
    }

    /**
     * Adds what the eyes see to {@code visible} and marks the walls they look at in {@code seenWalls}. The map is dark
     * but for the {@code lamps}, or, when they are null, not dark at all. The exact fields of vision stay here: their
     * corners are the ends of walls, those the PCs do not see among them, so nobody is ever sent one.
     */
    public static void see(List<WallDto> walls, List<MapObjectDto> objects, List<Eye> eyes,
                           @Nullable List<Lamp> lamps, FogGrid visible, SeenWalls seenWalls) {
        see(walls, objects, eyes, lamps, visible, null, seenWalls, NO_LIMIT, new Memo());
    }

    /**
     * {@link #see(List, List, List, List, FogGrid, SeenWalls)}, with what was worked out of the same walls and objects
     * before taken from {@code memo}, and what is worked out now kept in it: the eyes' and the lamps' fields of
     * vision. What the eyes see of a dark map without light, and the blocking objects in view, are added to {@code dim}
     * too, unless that is null.
     *
     * <p>Past the time given, what is left is not seen, and past half of it, the lamps left are not lit: only a map with
     * very many walls, PCs and lamps together takes that long.
     *
     * @return whether everything was worked out within the time
     */
    public static boolean see(List<WallDto> walls, List<MapObjectDto> objects, List<Eye> eyes,
                              @Nullable List<Lamp> lamps, FogGrid visible, @Nullable FogGrid dim, SeenWalls seenWalls,
                              Duration most, Memo memo) {
        Deadline deadline = Deadline.in(most);
        Scene scene = memo.scene(walls, objects);
        Set<Integer> seenObjects = new LinkedHashSet<>();
        List<Lit.Shining> shining = lamps == null ? List.of() : shining(scene, lamps, deadline.half());
        Lit lit = lamps == null ? null : new Lit(shining, visible.emptied());
        for (Eye eye : eyes) {
            look(scene, eye, lit, visible, dim == null ? visible : dim, seenWalls, seenObjects, true, deadline);
        }
        // The objects in view are shown dim at the least, by whatever light a side of them was seen.
        seeObjects(scene, seenObjects, dim == null ? visible : dim);
        if (dim != null) {
            visible.or(dim);
        }
        return !deadline.passed() && (lamps == null || shining.size() == lamps.size());
    }

    /**
     * The way a PC went: the PC at each spot it looked round from.
     *
     * @param carried the lamp the PC carries, wherever it stands; null when it carries none that is lit
     * @param left the lamp it carries where it stands now, one of the map's, which was not there on its way; null when
     *             it has none
     */
    public record Walk(List<Eye> eyes, @Nullable Lamp carried, @Nullable Lamp left) {
    }

    /**
     * Adds what the PCs see along the ways they went to {@code explored}, and marks the walls they look at from them in
     * {@code seenWalls}. The map is dark but for the {@code lamps} and the light each PC carries with it, or, when the
     * lamps are null, not dark at all. What the ways have in common, the walls and what the lamps shine on, is worked
     * out once for them all. Past the time given, looked at before every spot, the rest of the ways is left unexplored.
     *
     * @return how long each of the ways took, in nanoseconds, the first with what they have in common
     */
    public static long @NonNull [] explore(List<WallDto> walls, List<MapObjectDto> objects, List<Walk> walks,
                                          @Nullable List<Lamp> lamps, FogGrid explored, SeenWalls seenWalls,
                                          Duration most) {
        return explore(walls, objects, walks, lamps, explored, seenWalls, most, new Memo());
    }

    /**
     * {@link #explore(List, List, List, List, FogGrid, SeenWalls, Duration)}, with what blocks the view and what the
     * lamps shine on taken from {@code memo} when it has them of the same walls and objects. The fields of vision on
     * the ways are not kept: each spot is passed once.
     */
    public static long @NonNull [] explore(List<WallDto> walls, List<MapObjectDto> objects, List<Walk> walks,
                                          @Nullable List<Lamp> lamps, FogGrid explored, SeenWalls seenWalls,
                                          Duration most, Memo memo) {
        long[] took = new long[walks.size()];
        if (walks.isEmpty()) {
            return took;
        }
        Deadline deadline = Deadline.in(most);
        long from = deadline.began();
        Scene scene = memo.scene(walls, objects);
        List<Lit.Shining> shining = lamps == null ? List.of() : shining(scene, lamps, deadline);
        Map<Optional<Lamp>, Lit> standing = new HashMap<>(); // by the lamp left out
        Set<Integer> seenObjects = new LinkedHashSet<>();
        for (int i = 0; i < walks.size() && !deadline.passed(); i++) {
            Walk walk = walks.get(i);
            Lit without = lamps == null ? null : standing.computeIfAbsent(Optional.ofNullable(walk.left()),
                    left -> new Lit(without(shining, left.orElse(null)), explored.emptied()));
            for (Eye eye : walk.eyes()) {
                if (deadline.passed()) {
                    break;
                }
                Lit lit = without;
                if (lit != null && walk.carried() != null) {
                    Lamp here = new Lamp(eye.x(), eye.y(), walk.carried().radius(), walk.carried().shadows(),
                            true);
                    lit = lit.withCarried(new Lit.Shining(here, shine(scene, here, false)));
                }
                look(scene, eye, lit, explored, explored, seenWalls, seenObjects, false, deadline);
            }
            long now = System.nanoTime();
            took[i] = now - from;
            from = now;
        }
        seeObjects(scene, seenObjects, explored);
        return took;
    }

    /** The lamps but {@code left}: only one of them when several are alike. */
    private static List<Lit.Shining> without(List<Lit.Shining> lamps, @Nullable Lamp left) {
        List<Lit.Shining> rest = new ArrayList<>(lamps);
        for (int i = 0; left != null && i < rest.size(); i++) {
            if (rest.get(i).lamp().equals(left)) {
                rest.remove(i);
                break;
            }
        }
        return rest;
    }

    /** The lamps and what they shine on, but those not come to before the deadline. */
    private static List<Lit.Shining> shining(Scene scene, List<Lamp> lamps, Deadline deadline) {
        return lamps.stream().takeWhile(_ -> !deadline.passed())
                .map(lamp -> new Lit.Shining(lamp, shine(scene, lamp, true))).toList();
    }

    /**
     * What the eye sees, on a map lit by {@code lit}, or not dark at all when that is null: see the other looks. What
     * it sees of a dark map without light goes into {@code dim}, the rest into {@code visible}. Its
     * field of vision is kept with the scene when {@code keep} says so, for an eye that may well look from the same spot
     * again. Past the deadline it sees nothing more.
     */
    private static void look(Scene scene, Eye eye, @Nullable Lit lit, FogGrid visible, FogGrid dim,
                             SeenWalls seenWalls, Set<Integer> seenObjects, boolean keep, Deadline deadline) {
        if (eye.radiusSquares() <= 0 || deadline.passed()) {
            // Without a radius not even its own spot, as a PC without vision is not an eye at all (see FogService).
            return;
        }
        double radius = eye.radiusSquares() * SQUARE;
        if (lit == null) {
            look(scene, eye.x(), eye.y(), radius, visible, seenWalls, seenObjects, keep);
            return;
        }
        double dark = Math.min(radius, eye.darkSquares() * SQUARE);
        if (dark > 0) {
            look(scene, eye.x(), eye.y(), dark, dim, seenWalls, seenObjects, keep);
        }
        lookAtLight(scene, lit, eye.x(), eye.y(), radius, visible, seenWalls, seenObjects, keep, deadline);
    }

    /**
     * The cells of {@code board} each lamp lights, within its radius and as {@link FogGrid#addLit} has them. What was
     * worked out of the same walls and objects before is taken from {@code memo}, and what is worked out now kept in
     * it. None for those of the lamps not come to within the time given.
     */
    public static @NonNull List<FogGrid.Patch> lit(List<WallDto> walls, List<MapObjectDto> objects, List<Lamp> lamps,
                                                   FogGrid board, Duration most, Memo memo) {
        Deadline deadline = Deadline.in(most);
        Scene scene = memo.scene(walls, objects);
        return lamps.stream().map(lamp -> {
            if (deadline.passed()) {
                return FogGrid.Patch.NONE;
            }
            FogGrid cells = board.emptied();
            cells.addLit(shine(scene, lamp, true), lamp.x(), lamp.y(), lamp.radius());
            FogGrid.Patch patch = cells.patch();
            return patch == null ? FogGrid.Patch.NONE : patch;
        }).toList();
    }

    /**
     * Whether nothing stands between the two spots: no wall, no object that blocks the view but those the first spot is
     * in, and no side of a darkness. It asks each of them once, and works out no field of vision.
     */
    public static boolean nothingBetween(List<WallDto> walls, List<MapObjectDto> objects, double fromX, double fromY,
                                         double toX, double toY, Memo memo) {
        Scene scene = memo.scene(walls, objects);
        List<Segment> sides = scene.all().segments();
        for (int i = 0; i < sides.size(); i++) {
            // Whether the first spot is in the object is asked last, of the few whose sides are in the way.
            if (sides.get(i).standsBetween(fromX, fromY, toX, toY)
                    && (i < scene.blocking().size() || !Polygon.contains(objectAt(scene, i), fromX, fromY))) {
                return false;
            }
        }
        return scene.darkSides().stream().noneMatch(side -> side.standsBetween(fromX, fromY, toX, toY));
    }

    /** The outline of the object that a side among all that blocks the view is of. */
    private static double[] objectAt(Scene scene, int side) {
        return scene.outlines().get(scene.all().objects().get(side - scene.blocking().size()));
    }

    /**
     * What blocks the view stops a light too, and darkness swallows it; an object it stands in or on does not. A lamp
     * stays where it is more often than not: its light is kept as the fields of vision of the PCs are, when
     * {@code keep} says so.
     */
    private static double[] shine(Scene scene, Lamp lamp, boolean keep) {
        if (!lamp.shadows()) {
            return Visibility.polygon(lamp.x(), lamp.y(), lamp.radius(), List.of());
        }
        return sight(scene, blockers(scene, lamp.x(), lamp.y()), lamp.x(), lamp.y(), lamp.radius(), keep).polygon();
    }

    /**
     * What is seen from ({@code x}, {@code y}) as far as {@code radius}, past the {@code blockers} of that spot: taken
     * from what the scene keeps, and kept there, when {@code keep} says so.
     */
    private static Visibility.Sight sight(Scene scene, Blockers blockers, double x, double y, double radius,
                                          boolean keep) {
        // A line of sight reaches only as far into darkness as its vision limit, also from inside it.
        Supplier<Visibility.Sight> work = () -> Visibility.sight(x, y, radius, blockers.segments(), scene.darkness());
        return keep ? scene.kept().sight(x, y, radius, work) : work.get();
    }

    private static @NonNull Scene scene(List<WallDto> all, List<MapObjectDto> mapObjects) {
        List<WallLine> blocking = new ArrayList<>();
        for (WallDto wall : all) {
            if (wall.blocksVision()) {
                int firstPiece = 0;
                for (Segment line : wall.segments()) {
                    blocking.add(new WallLine(wall.id(), line, firstPiece));
                    firstPiece += SeenWalls.count(line.length());
                }
            }
        }
        List<Segment> wallSegments = blocking.stream().map(WallLine::line).toList();
        // Darkness hides itself as well as what lies behind it, so it never counts as an ordinary blocking object.
        List<double[]> outlines = mapObjects.stream()
                .filter(o -> o.blocksVision() && !o.darkness()).map(o -> o.outline(SQUARE)).toList();
        List<Visibility.Darkness> darkness = mapObjects.stream().filter(MapObjectDto::darkness)
                .map(o -> new Visibility.Darkness(o.outline(SQUARE), (double) o.visionLimit() * SQUARE)).toList();
        List<Segment> darkSides = darkness.stream().flatMap(d -> Polygon.edges(d.outline()).stream()).toList();
        return new Scene(blocking, outlines, blockers(wallSegments, outlines, _ -> true), darkness, darkSides,
                new Kept());
    }

    /**
     * What a PC at ({@code x}, {@code y}) seeing {@code radius} pixels sees: added to {@code visible}, the walls it
     * looks at marked in {@code seenWalls}, and the blocking objects it sees a side of added to {@code seenObjects}.
     */
    private static void look(Scene scene, double x, double y, double radius, FogGrid visible, SeenWalls seenWalls,
                             Set<Integer> seenObjects, boolean keep) {
        Blockers blockers = blockers(scene, x, y);
        Visibility.Sight sight = sight(scene, blockers, x, y, radius, keep);
        visible.addPolygon(sight.polygon(), x, y, radius);
        for (Visibility.Glimpse glimpse : sight.glimpses()) {
            glimpsed(scene, blockers, glimpse.wall(), glimpse.from(), glimpse.to(), seenWalls, seenObjects);
        }
    }

    /**
     * A PC saw the stretch from {@code from} to {@code to} of the blocker {@code index} (see {@link Blockers}): of a
     * wall, that stretch is marked in {@code seenWalls}; of an object's side, the object is added to
     * {@code seenObjects}.
     */
    private static void glimpsed(Scene scene, Blockers blockers, int index, double from, double to,
                                 SeenWalls seenWalls, Set<Integer> seenObjects) {
        List<WallLine> blocking = scene.blocking();
        if (index < blocking.size()) {
            WallLine wall = blocking.get(index);
            seenWalls.mark(wall.wall(), wall.firstPiece(), wall.line().length(), from, to);
        } else {
            seenObjects.add(blockers.objects().get(index - blocking.size()));
        }
    }

    /** What blocks the view from a spot: the walls, then the sides of the objects, with the object each is of. */
    private record Blockers(List<Segment> segments, List<Integer> objects) {
    }

    /** A PC standing on a blocking object looks out over it. */
    private static Blockers blockers(Scene scene, double x, double y) {
        List<double[]> outlines = scene.outlines();
        if (outlines.stream().noneMatch(outline -> Polygon.contains(outline, x, y))) {
            return scene.all();
        }
        return blockers(scene.all().segments().subList(0, scene.blocking().size()), outlines,
                outline -> !Polygon.contains(outline, x, y));
    }

    private static @NonNull Blockers blockers(List<Segment> wallSegments, List<double[]> outlines,
                                              Predicate<double[]> blocks) {
        List<Segment> blockers = new ArrayList<>(wallSegments);
        List<Integer> blockerObjects = new ArrayList<>();
        for (int i = 0; i < outlines.size(); i++) {
            double[] outline = outlines.get(i);
            if (blocks.test(outline)) {
                for (Segment side : Polygon.edges(outline)) {
                    blockers.add(side);
                    blockerObjects.add(i);
                }
            }
        }
        return new Blockers(blockers, blockerObjects);
    }

    /** As {@link #look} for what is lit: the cells in view that are lit, and the faces in view that light falls on. */
    private static void lookAtLight(Scene scene, Lit lit, double x, double y, double radius, FogGrid visible,
                                    SeenWalls seenWalls, Set<Integer> seenObjects, boolean keep, Deadline deadline) {
        Blockers blockers = blockers(scene, x, y);
        Visibility.Sight sight = sight(scene, blockers, x, y, radius, keep);
        FogGrid seen = visible.emptied();
        seen.addPolygon(sight.polygon(), x, y, radius);
        seen.and(lit.cells());
        visible.or(seen);
        for (Visibility.Glimpse glimpse : sight.glimpses()) {
            if (deadline.passed()) {
                return;
            }
            Segment face = blockers.segments().get(glimpse.wall());
            for (double[] stretch : litStretches(face, glimpse.from(), glimpse.to(), lit, x, y,
                    deadline)) {
                glimpsed(scene, blockers, glimpse.wall(), stretch[0], stretch[1], seenWalls, seenObjects);
            }
        }
    }

    /**
     * The stretches of a face, from {@code from} to {@code to} along it, that light falls on from the side the eye at
     * ({@code x}, {@code y}) looks from; those not come to before the deadline are left out.
     */
    private static List<double[]> litStretches(Segment face, double from, double to, Lit lit, double x, double y,
                                               Deadline deadline) {
        double length = face.length();
        double side = face.side(x, y) >= 0 ? BESIDE : -BESIDE;
        double[] normal = face.normal(side);
        double nx = normal[0];
        double ny = normal[1];
        int pieces = Math.max(1, (int) Math.ceil((to - from) * length / FACE_STEP));
        List<double[]> stretches = new ArrayList<>();
        double[] current = null;
        for (int piece = 0; piece < pieces && !deadline.passed(); piece++) {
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
    private static void seeObjects(Scene scene, Set<Integer> seenObjects, FogGrid visible) {
        for (int i : seenObjects) {
            double[] outline = scene.outlines().get(i);
            int corners = outline.length / 2;
            double[] center = Polygon.center(outline);
            double cx = center[0];
            double cy = center[1];
            double reach = 0;
            for (int corner = 0; corner < corners; corner++) {
                reach = Math.max(reach, Math.hypot(outline[2 * corner] - cx, outline[2 * corner + 1] - cy));
            }
            visible.addPolygon(outline, cx, cy, reach);
        }
    }
}
