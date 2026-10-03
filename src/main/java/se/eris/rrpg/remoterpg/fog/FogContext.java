package se.eris.rrpg.remoterpg.fog;

import se.eris.rrpg.remoterpg.domain.TokenType;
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

    public FogDto toDto() {
        if (!enabled) {
            return null;
        }
        return new FogDto(visible.cell(), visible.cols(), visible.rows(), visible.toBase64(), explored.toBase64());
    }
}
