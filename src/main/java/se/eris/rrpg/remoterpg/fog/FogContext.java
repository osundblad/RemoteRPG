package se.eris.rrpg.remoterpg.fog;

import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.FogDto;
import se.eris.rrpg.remoterpg.dto.WallDto;

import java.util.List;

/**
 * What the players are allowed to know about a session: the visible and explored bitmaps, or nothing at all
 * when fog of war is off (then they may see everything).
 */
public record FogContext(boolean enabled, FogGrid visible, FogGrid explored) {

    private static final FogContext DISABLED = new FogContext(false, null, null);

    public static FogContext disabled() {
        return DISABLED;
    }

    /** PC tokens are always known to the players; NPC tokens only while they stand in the visible area. */
    public boolean tokenVisible(TokenType type, double x, double y) {
        return !enabled || type == TokenType.PC || visible.at(x, y);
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
     * fog, a door (including a revealed secret door) is known once its centre has been explored, and a plain wall
     * once any part of it has. A still hidden secret door, or a revealed one whose centre is still unexplored, is
     * shown as a plain wall wherever a wall would be, so a gap in the line never gives it away.
     */
    public WallDto playerView(WallDto wall) {
        if (wall.isDoor() && (!enabled || centreExplored(wall))) {
            return wall;
        }
        if (wall.kind() == WallKind.DOOR || (enabled && !anyPartExplored(wall))) {
            return null;
        }
        return wall.kind() == WallKind.WALL ? wall : wall.asPlainWall();
    }

    private boolean centreExplored(WallDto wall) {
        // A closed door blocks the view, so the cell it runs through is often in its own shadow: also look at the
        // cells right next to the centre on either side of the door.
        return exploredNear(wall, (wall.x1() + wall.x2()) / 2, (wall.y1() + wall.y2()) / 2);
    }

    private boolean anyPartExplored(WallDto wall) {
        double length = Math.hypot(wall.x2() - wall.x1(), wall.y2() - wall.y1());
        int steps = Math.max(1, (int) Math.ceil(length / explored.cell()));
        for (int i = 0; i <= steps; i++) {
            double t = (double) i / steps;
            if (exploredNear(wall, wall.x1() + (wall.x2() - wall.x1()) * t, wall.y1() + (wall.y2() - wall.y1()) * t)) {
                return true;
            }
        }
        return false;
    }

    /** Whether the cell at the point, or the cell on either side of the wall next to it, has been explored. */
    private boolean exploredNear(WallDto wall, double x, double y) {
        double length = Math.hypot(wall.x2() - wall.x1(), wall.y2() - wall.y1());
        double step = explored.cell();
        double nx = length == 0 ? 0 : -(wall.y2() - wall.y1()) / length * step;
        double ny = length == 0 ? 0 : (wall.x2() - wall.x1()) / length * step;
        return explored.at(x, y) || explored.at(x + nx, y + ny) || explored.at(x - nx, y - ny);
    }

    public FogDto toDto() {
        if (!enabled) {
            return null;
        }
        return new FogDto(visible.cell(), visible.cols(), visible.rows(), visible.toBase64(), explored.toBase64());
    }
}
