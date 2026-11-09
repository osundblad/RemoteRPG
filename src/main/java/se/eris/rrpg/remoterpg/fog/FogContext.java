package se.eris.rrpg.remoterpg.fog;

import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.FogDto;
import se.eris.rrpg.remoterpg.dto.WallDto;

import java.util.List;

/**
 * What the players are allowed to know about a session: the visible and explored bitmaps, the parts of walls the PCs
 * have looked at and their exact fields of vision (Base64 encoded {@link Sights}), or nothing at all when fog of war
 * is off (then they may see everything).
 */
public record FogContext(boolean enabled, FogGrid visible, FogGrid explored, SeenWalls seenWalls, String sight) {

    private static final FogContext DISABLED = new FogContext(false, null, null, SeenWalls.none(), "");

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
     * territory. Like the map itself, it stays known when the PCs look away.
     */
    public boolean objectVisible(boolean revealed, double x, double y) {
        return revealed && (!enabled || explored.at(x, y));
    }

    /**
     * A drawing by the GM is known once any part of it lies in explored territory. Player drawings are the
     * players' own and always visible to them.
     */
    public boolean strokeVisible(boolean playerDrawn, List<Double> points) {
        if (!enabled || playerDrawn) {
            return true;
        }
        for (int i = 0; i + 1 < points.size(); i += 2) {
            if (explored.at(points.get(i), points.get(i + 1))) {
                return true;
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
        double[] extent = seenWalls.extent(wall.id(), Math.hypot(wall.x2() - wall.x1(), wall.y2() - wall.y1()));
        return extent == null ? null : plain.between(extent[0], extent[1]);
    }

    private boolean centreExplored(WallDto wall) {
        // A closed door blocks the view, so the cell it runs through is often in its own shadow: also look at the
        // cells right next to the centre on either side of the door.
        double length = Math.hypot(wall.x2() - wall.x1(), wall.y2() - wall.y1());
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
                sight);
    }
}
