package se.eris.rrpg.remoterpg.fog;

import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.FogDto;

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

    /** A drawing is known once any part of it lies in explored territory. */
    public boolean strokeVisible(List<Double> points) {
        if (!enabled) {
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
     * Players only know about ordinary doors, and only once the centre of the door has been explored. Walls and
     * secret doors are never theirs to see.
     */
    public boolean doorVisible(WallKind kind, double x1, double y1, double x2, double y2) {
        if (kind != WallKind.DOOR) {
            return false;
        }
        if (!enabled) {
            return true;
        }
        // Only the centre of the door counts. A closed door blocks the view, so the cell it runs through is often
        // in its own shadow: also look at the cells right next to the centre on either side of the door.
        double length = Math.hypot(x2 - x1, y2 - y1);
        double step = explored.cell();
        double cx = (x1 + x2) / 2;
        double cy = (y1 + y2) / 2;
        double nx = length == 0 ? 0 : -(y2 - y1) / length * step;
        double ny = length == 0 ? 0 : (x2 - x1) / length * step;
        return explored.at(cx, cy) || explored.at(cx + nx, cy + ny) || explored.at(cx - nx, cy - ny);
    }

    public FogDto toDto() {
        if (!enabled) {
            return null;
        }
        return new FogDto(visible.cell(), visible.cols(), visible.rows(), visible.toBase64(), explored.toBase64());
    }
}
