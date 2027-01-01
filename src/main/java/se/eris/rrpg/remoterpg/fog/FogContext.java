package se.eris.rrpg.remoterpg.fog;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.GridShape;
import se.eris.rrpg.remoterpg.domain.TokenSize;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.FloorDto;
import se.eris.rrpg.remoterpg.dto.FogDto;
import se.eris.rrpg.remoterpg.dto.KnownWallDto;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.WallDto;

import java.util.ArrayList;
import java.util.Collection;
import java.util.List;

import static se.eris.rrpg.remoterpg.domain.BoardGrid.SQUARE;

/**
 * What the players are allowed to know about a session: the visible and explored bitmaps, the parts of walls the PCs
 * have looked at, or nothing at all when fog of war is off (then they may see everything). {@code dim} holds those of
 * the visible cells that the PCs see without light, null where that was not worked out (a map that is not dark, say).
 * {@code shape} is the map's grid, whose squares or hexes a token's footprint is in.
 */
public record FogContext(boolean enabled, FogGrid visible, FogGrid explored, @Nullable FogGrid dim,
                         SeenWalls seenWalls, GridShape shape) {

    private static final FogContext DISABLED = new FogContext(false, null, null, null, SeenWalls.none(),
            GridShape.SQUARES);

    public static @NonNull FogContext disabled() {
        return DISABLED;
    }

    /**
     * How what is explored compares with what was before: the same, more (everything that was, and more), or anything
     * else, a map whose fog was turned on or off between the two among it.
     */
    public enum Explored { SAME, MORE, OTHER }

    /**
     * How what is explored here compares with {@code before}. What the players know of drawings, objects and floors
     * ({@link #strokeVisible}, {@link #objectVisible}, {@link #floorVisible}) is told by that alone, and what is
     * explored never makes less known: with the same explored they know the same of them, and with more they have
     * lost none. Without fog of war in both, they know the same too.
     */
    public @NonNull Explored exploredSince(FogContext before) {
        if (!enabled || !before.enabled) {
            return enabled == before.enabled ? Explored.SAME : Explored.OTHER;
        }
        if (explored.sameAs(before.explored)) {
            return Explored.SAME;
        }
        return explored.covers(before.explored) ? Explored.MORE : Explored.OTHER;
    }

    /**
     * Where more is explored here than in {@code before}, when {@link #exploredSince} says {@link Explored#MORE}: the
     * box around it, a fog cell wider on every side (see {@link FogGrid#moreThan}).
     */
    public @NonNull Box moreExploredSince(FogContext before) {
        return explored.moreThan(before.explored);
    }

    /**
     * Whether a drawing through these points comes into {@code more} at all, with any of what {@link #strokeVisible}
     * looks at. When more was explored only there (see {@link #moreExploredSince}), a drawing that does not is known
     * to the players as it was before, without asking.
     */
    public static boolean strokeReaches(double[] points, Box more) {
        if (points.length >= 2 && !more.misses(points[0], points[1], points[0], points[1])) {
            return true;
        }
        for (int i = 0; i + 3 < points.length; i += 2) {
            if (!more.misses(points[i], points[i + 1], points[i + 2], points[i + 3])) {
                return true;
            }
        }
        return false;
    }

    /**
     * PC tokens are always known to the players. NPC tokens only once the GM has revealed them, and with fog of war
     * on only while the middle of a square or hex of their footprint (see {@link TokenSize#anyCellCentre}) is in the
     * visible area: for a token of one square or hex, its own center.
     */
    public boolean tokenVisible(TokenType type, boolean revealed, double x, double y, double size) {
        if (type == TokenType.PC) {
            return true;
        }
        return revealed && (!enabled || TokenSize.anyCellCenter(shape, x, y, size, visible::at));
    }

    /**
     * An object is known once the GM has revealed it, and with fog of war on only while its center lies in explored
     * territory. Like the map itself, it stays known when the PCs look away. The PCs see only a little way into
     * darkness, so its center often stays unexplored: darkness is also known once explored territory touches its edge.
     */
    public boolean objectVisible(MapObjectDto object) {
        if (!object.revealed()) {
            return false;
        }
        if (!enabled || explored.at(object.x(), object.y())) {
            return true;
        }
        return object.darkness() && edgeExplored(object.outline(SQUARE));
    }

    /**
     * Whether explored territory lies just outside the polygon: points along each edge, about a fog cell apart and
     * pushed a {@link FogGrid#BASE_CELL base cell} (in world pixels, whatever the size of the cells) outwards.
     */
    private boolean edgeExplored(double[] outline) {
        double[] center = Polygon.center(outline);
        double cx = center[0];
        double cy = center[1];
        double step = FogGrid.BASE_CELL;
        for (Segment edge : Polygon.edges(outline)) {
            double x1 = edge.x1();
            double y1 = edge.y1();
            double dx = edge.x2() - x1;
            double dy = edge.y2() - y1;
            if (dx == 0 && dy == 0) {
                continue;
            }
            double[] normal = edge.normal(-step);
            double nx = normal[0];
            double ny = normal[1];
            if ((x1 + dx / 2 - cx) * nx + (y1 + dy / 2 - cy) * ny < 0) {
                nx = -nx;
                ny = -ny;
            }
            if (explored.anyAlong(x1, y1, edge.x2(), edge.y2(), nx, ny)) {
                return true;
            }
        }
        return false;
    }

    /** A floor is known, all of it, once any part of it lies in explored territory; its edge alone is not enough. */
    public boolean floorVisible(FloorDto floor) {
        return !enabled || explored.touches(floor.points());
    }

    /**
     * A drawing by the GM is known once any part of it lies in explored territory. Player drawings are the
     * players' own and always visible to them.
     */
    public boolean strokeVisible(boolean playerDrawn, double[] points) {
        if (!enabled || playerDrawn) {
            return true;
        }
        if (points.length >= 2 && explored.at(points[0], points[1])) {
            return true;
        }
        // Along each segment about a fog cell apart, so a line across an explored corridor is known too.
        for (int i = 0; i + 3 < points.length; i += 2) {
            if (explored.anyAlong(points[i], points[i + 1], points[i + 2], points[i + 3], 0, 0)) {
                return true;
            }
        }
        return false;
    }

    /**
     * What the players know about a wall, or null when they know nothing. Without fog they know everything. With
     * fog, a door or window (including a revealed secret door) is known once its center has been explored or a PC has
     * looked at the {@link SeenWalls#PIECE piece} of it at its center, and a plain
     * wall once a PC has looked at it: a wall that only touches the explored area, like the side of a passage behind a
     * closed secret door, stays unknown. Only the seen part of a wall is sent, from the first to the last seen
     * {@link SeenWalls#PIECE piece}, so a long wall does not give away how far it runs. A still hidden secret door,
     * or a revealed one whose center is still unexplored, is shown as a plain wall once looked at, so a gap in the
     * line never gives it away; it looks like the wall it lies in, one of the map's {@code walls} (see
     * {@link WallDto#asPlainWallAmong}), so neither does its color, nor the hatching along it.
     */
    public @Nullable WallDto playerView(WallDto wall, Collection<WallDto> walls) {
        if (wall.isOpenable() && (!enabled || centerExplored(wall))) {
            return wall;
        }
        // A wall without a kind (none is stored: every way a wall comes in refuses one) is a plain wall, as WallDto's
        // isOpenable and blocksVision count it.
        WallKind kind = wall.kind();
        if (kind != null && kind.isDoorOrWindow()) {
            return null;
        }
        WallDto plain = kind == WallKind.WALL ? wall : wall.asPlainWallAmong(walls);
        if (!enabled) {
            return plain;
        }
        List<WallDto.Stretch> seen = seenStretches(wall);
        return seen.isEmpty() ? null : plain.seen(seen);
    }

    /**
     * What the PCs have seen of each straight line of the wall, in order: from the first to the last seen piece of the
     * line, as what lies between two spots of a straight line is no secret. What lies between two lines is one: of a
     * wall that bends, lines not seen are left out.
     */
    private @NonNull List<WallDto.Stretch> seenStretches(WallDto wall) {
        List<WallDto.Stretch> seen = new ArrayList<>();
        int firstPiece = 0;
        List<Segment> lines = wall.segments();
        for (int i = 0; i < lines.size(); i++) {
            double length = lines.get(i).length();
            double[] extent = lines.size() == 1 ? seenWalls.extent(wall.id(), length)
                    : seenWalls.extent(wall.id(), firstPiece, length);
            if (extent != null) {
                seen.add(new WallDto.Stretch(i, extent[0], extent[1]));
            }
            firstPiece += SeenWalls.count(length);
        }
        return seen;
    }

    private boolean centerExplored(WallDto wall) {
        // A closed door blocks the view, so the cell it runs through is often in its own shadow: also look a base cell
        // (in world pixels, whatever the size of the cells) to either side of its center, and at whether a PC has
        // looked at the door there, which tells it on a large board's coarser cells too.
        double cx = (wall.x1() + wall.x2()) / 2;
        double cy = (wall.y1() + wall.y2()) / 2;
        double[] normal = wall.segments().getFirst().normal(FogGrid.BASE_CELL);
        double nx = normal[0];
        double ny = normal[1];
        return explored.at(cx, cy) || explored.at(cx + nx, cy + ny) || explored.at(cx - nx, cy - ny)
                || seenWalls.seenAt(wall.id(), wall.length(), 0.5);
    }

    /**
     * What the players know of each of the map's {@code walls}, as {@link #playerView} has it: the whole of a door or
     * window they know, the seen part of a wall (or of a secret door they take for one), and nothing of the rest.
     */
    private @NonNull List<KnownWallDto> knownWalls(Collection<WallDto> walls) {
        List<KnownWallDto> known = new ArrayList<>();
        for (WallDto wall : walls) {
            if (wall.isOpenable() && centerExplored(wall)) {
                known.add(new KnownWallDto(wall.id(), 0, 1));
            } else if (wall.kind() == null || !wall.kind().isDoorOrWindow()) {
                known.addAll(known(wall));
            }
        }
        return known;
    }

    /** The seen stretches of the wall as parts of its whole length, those that meet at a bend as one. */
    private @NonNull List<KnownWallDto> known(WallDto wall) {
        List<WallDto.Stretch> seen = seenStretches(wall);
        List<Segment> lines = wall.segments();
        if (lines.size() == 1) {
            return seen.stream().map(s -> new KnownWallDto(wall.id(), s.from(), s.to())).toList();
        }
        double[] starts = new double[lines.size() + 1];
        for (int i = 0; i < lines.size(); i++) {
            starts[i + 1] = starts[i] + lines.get(i).length();
        }
        double whole = starts[lines.size()];
        List<KnownWallDto> known = new ArrayList<>();
        for (WallDto.Stretch s : seen) {
            double length = lines.get(s.line()).length();
            double from = (starts[s.line()] + s.from() * length) / whole;
            double to = s.to() >= 1 ? starts[s.line() + 1] / whole : (starts[s.line()] + s.to() * length) / whole;
            if (!known.isEmpty() && known.getLast().to() == from) {
                from = known.removeLast().from();
            }
            known.add(new KnownWallDto(wall.id(), from, to));
        }
        return known;
    }

    /** The fog as the players get it; null without fog. */
    public @Nullable FogDto toDto() {
        return toDto(null);
    }

    /** The fog as the GM gets it, with what the players know of the map's {@code walls}; null without fog. */
    public @Nullable FogDto toGmDto(Collection<WallDto> walls) {
        return enabled ? toDto(knownWalls(walls)) : null;
    }

    private @Nullable FogDto toDto(@Nullable List<KnownWallDto> knownWalls) {
        if (!enabled) {
            return null;
        }
        return new FogDto(visible.originX(), visible.originY(), visible.cell(), visible.cols(), visible.rows(),
                visible.toBase64(), explored.toBase64(), dim == null ? null : dim.toBase64(), knownWalls);
    }
}
