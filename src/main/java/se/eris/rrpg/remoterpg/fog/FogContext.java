package se.eris.rrpg.remoterpg.fog;

import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.FloorDto;
import se.eris.rrpg.remoterpg.dto.FogDto;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.WallDto;


import static se.eris.rrpg.remoterpg.domain.BoardGrid.SQUARE;

/**
 * What the players are allowed to know about a session: the visible and explored bitmaps, the parts of walls the PCs
 * have looked at and their exact fields of vision (Base64 encoded {@link Sights}; on a dark map those of what is lit apart,
 * else null), or nothing at all when fog of war
 * is off (then they may see everything).
 */
public record FogContext(boolean enabled, FogGrid visible, FogGrid explored, SeenWalls seenWalls, String sight,
                         String litSight) {

    private static final FogContext DISABLED = new FogContext(false, null, null, SeenWalls.none(), "", null);

    public static FogContext disabled() {
        return DISABLED;
    }

    /**
     * PC tokens are always known to the players. NPC tokens only once the GM has revealed them, and with fog of war
     * on only while they stand in the visible area.
     */
    public boolean tokenVisible(TokenType type, boolean revealed, double x, double y) {
        if (type == TokenType.PC) {
            return true;
        }
        return revealed && (!enabled || visible.at(x, y));
    }

    /**
     * An object is known once the GM has revealed it, and with fog of war on only while its centre lies in explored
     * territory. Like the map itself, it stays known when the PCs look away. The PCs see only a little way into
     * darkness, so its centre often stays unexplored: darkness is also known once explored territory touches its edge.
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
     * pushed a cell outwards, so that the cell they fall in lies outside the polygon.
     */
    private boolean edgeExplored(double[] outline) {
        double[] centre = Polygon.centre(outline);
        double cx = centre[0];
        double cy = centre[1];
        double step = explored.cell();
        for (Segment edge : Polygon.edges(outline)) {
            double x1 = edge.x1();
            double y1 = edge.y1();
            double dx = edge.x2() - x1;
            double dy = edge.y2() - y1;
            double length = Math.hypot(dx, dy);
            if (length == 0) {
                continue;
            }
            double nx = dy / length * step;
            double ny = -dx / length * step;
            if ((x1 + dx / 2 - cx) * nx + (y1 + dy / 2 - cy) * ny < 0) {
                nx = -nx;
                ny = -ny;
            }
            int samples = (int) Math.ceil(length / step);
            for (int i = 0; i <= samples; i++) {
                double t = (double) i / samples;
                if (explored.at(x1 + dx * t + nx, y1 + dy * t + ny)) {
                    return true;
                }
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
        double step = explored.cell();
        for (int i = 0; i + 3 < points.length; i += 2) {
            double x1 = points[i];
            double y1 = points[i + 1];
            double dx = points[i + 2] - x1;
            double dy = points[i + 3] - y1;
            int samples = Math.max(1, (int) Math.ceil(Math.hypot(dx, dy) / step));
            for (int s = 1; s <= samples; s++) {
                double t = (double) s / samples;
                if (explored.at(x1 + dx * t, y1 + dy * t)) {
                    return true;
                }
            }
        }
        return false;
    }

    /**
     * What the players know about a wall, or null when they know nothing. Without fog they know everything. With
     * fog, a door or window (including a revealed secret door) is known once its centre has been explored, and a plain wall
     * once a PC has looked at it: a wall that only touches the explored area, like the side of a passage behind a
     * closed secret door, stays unknown. Only the seen part of a wall is sent, from the first to the last seen
     * {@link SeenWalls#PIECE piece}, so a long wall does not give away how far it runs. A still hidden secret door,
     * or a revealed one whose centre is still unexplored, is shown as a plain wall once looked at, so a gap in the
     * line never gives it away.
     */
    public WallDto playerView(WallDto wall) {
        if (wall.isOpenable() && (!enabled || centreExplored(wall))) {
            return wall;
        }
        if (wall.kind() == WallKind.DOOR || wall.kind() == WallKind.WINDOW) {
            return null;
        }
        WallDto plain = wall.kind() == WallKind.WALL ? wall : wall.asPlainWall();
        if (!enabled) {
            return plain;
        }
        double[] extent = seenWalls.extent(wall.id(), wall.length());
        return extent == null ? null : plain.between(extent[0], extent[1]);
    }

    private boolean centreExplored(WallDto wall) {
        // A closed door blocks the view, so the cell it runs through is often in its own shadow: also look at the
        // cells right next to the centre on either side of the door.
        double length = wall.length();
        double step = explored.cell();
        double cx = (wall.x1() + wall.x2()) / 2;
        double cy = (wall.y1() + wall.y2()) / 2;
        double nx = length == 0 ? 0 : -(wall.y2() - wall.y1()) / length * step;
        double ny = length == 0 ? 0 : (wall.x2() - wall.x1()) / length * step;
        return explored.at(cx, cy) || explored.at(cx + nx, cy + ny) || explored.at(cx - nx, cy - ny);
    }

    public FogDto toDto() {
        if (!enabled) {
            return null;
        }
        return new FogDto(visible.originX(), visible.originY(), visible.cell(), visible.cols(), visible.rows(), visible.toBase64(), explored.toBase64(),
                sight, litSight);
    }
}
