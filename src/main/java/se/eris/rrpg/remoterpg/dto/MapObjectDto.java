package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.MapObject;

import java.util.UUID;

/**
 * A picture on a map, with its name and Markdown description. Objects with a higher {@code stackOrder} are drawn on
 * top. A {@code round} object is a disc {@code width} squares across. Without an image it is drawn in {@code color}.
 * A {@code visionLimit} makes it darkness: a line of sight reaches at most that many squares into it; null for an
 * ordinary object. It is drawn with {@code opacity}, from 0.1 (faint) to 1 (solid). An {@code overheadImageId} is a
 * second picture drawn over the tokens (a tree's crown, a house's roof); null for none. Nobody moves a {@code locked}
 * object, see {@link MapObject#isLocked()}. {@code light} is the light it gives, null for none.
 */
public record MapObjectDto(UUID id, String name, String description, UUID imageId, double x, double y, double width,
                           double height, double rotation, boolean playersCanMove, boolean revealed,
                           boolean blocksVision, boolean round, int stackOrder, String color, Integer visionLimit,
                           double opacity, UUID overheadImageId, boolean locked, Light light) {

    public static @NonNull MapObjectDto from(MapObject o) {
        return new MapObjectDto(o.getId(), o.getName(), o.getDescription(), o.getImageId(), o.getX(), o.getY(),
                o.getWidth(), o.getHeight(), o.getRotation(), o.isPlayersCanMove(), o.isRevealed(),
                o.isBlocksVision(), o.isRound(), o.getStackOrder(), o.getColor(), o.getVisionLimit(), o.getOpacity(),
                o.getOverheadImageId(), o.isLocked(), o.getLight());
    }

    /** The object at another place and angle, as relayed during a drag. */
    public @NonNull MapObjectDto placed(double x, double y, double rotation) {
        return new MapObjectDto(id, name, description, imageId, x, y, width, height, rotation, playersCanMove,
                revealed, blocksVision, round, stackOrder, color, visionLimit, opacity, overheadImageId, locked,
                light);
    }

    /** Whether the object is darkness. */
    public boolean darkness() {
        return visionLimit != null;
    }

    /** The corners of the object in board pixels, as {@link MapObject#outline(double)}. */
    public double[] outline(double squareSize) {
        return MapObject.outline(x, y, width, height, rotation, round, squareSize);
    }
}
