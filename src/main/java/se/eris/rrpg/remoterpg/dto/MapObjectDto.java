package se.eris.rrpg.remoterpg.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.Stairs;
import se.eris.rrpg.remoterpg.domain.StairsWay;

import java.util.List;
import java.util.UUID;

/**
 * A picture on a map, with its name and Markdown description. Objects with a higher {@code stackOrder} are drawn on
 * top. A {@code round} object is a disc {@code width} squares across. Without an image it is drawn in {@code color}.
 * A {@code visionLimit} makes it darkness: a line of sight reaches at most that many squares into it; null for an
 * ordinary object. It is drawn with {@code opacity}, from 0.1 (faint) to 1 (solid). An {@code overheadImageId} is a
 * second picture drawn over the tokens (a tree's crown, a house's roof); null for none. Nobody moves a {@code locked}
 * object, see {@link MapObject#isLocked()}. {@code light} is the light it gives, null for none. {@code stairs} is where
 * it leads up and down, null for no stairs; the players get it without the tags (see {@link #forPlayers}).
 */
public record MapObjectDto(UUID id, String name, String description, UUID imageId, double x, double y, double width,
                           double height, double rotation, boolean playersCanMove, boolean revealed,
                           boolean blocksVision, boolean round, int stackOrder, String color, Integer visionLimit,
                           double opacity, UUID overheadImageId, boolean locked, Light light,
                           @JsonInclude(JsonInclude.Include.NON_NULL) @Nullable Stairs stairs) {

    /** An object that is no stairs. */
    public MapObjectDto(UUID id, String name, String description, UUID imageId, double x, double y, double width,
                        double height, double rotation, boolean playersCanMove, boolean revealed,
                        boolean blocksVision, boolean round, int stackOrder, String color, Integer visionLimit,
                        double opacity, UUID overheadImageId, boolean locked, Light light) {
        this(id, name, description, imageId, x, y, width, height, rotation, playersCanMove, revealed, blocksVision,
                round, stackOrder, color, visionLimit, opacity, overheadImageId, locked, light, null);
    }

    public static @NonNull MapObjectDto from(MapObject o) {
        return new MapObjectDto(o.getId(), o.getName(), o.getDescription(), o.getImageId(), o.getX(), o.getY(),
                o.getWidth(), o.getHeight(), o.getRotation(), o.isPlayersCanMove(), o.isRevealed(),
                o.isBlocksVision(), o.isRound(), o.getStackOrder(), o.getColor(), o.getVisionLimit(), o.getOpacity(),
                o.getOverheadImageId(), o.isLocked(), o.getLight(),
                o.getStairs().goNowhere() ? null : o.getStairs());
    }

    /** The object at another place and angle, as relayed during a drag. */
    public @NonNull MapObjectDto placed(double x, double y, double rotation) {
        return new MapObjectDto(id, name, description, imageId, x, y, width, height, rotation, playersCanMove,
                revealed, blocksVision, round, stackOrder, color, visionLimit, opacity, overheadImageId, locked,
                light, stairs);
    }

    /**
     * The object as the players get it, {@code onMap} being all the objects of its map: of stairs only which ways
     * work, with no tag. Neither a tag nor that one has no match is theirs to know: it would tell them of stairs the
     * GM has not shown them. Nor may they move stairs, whatever the GM lets them do with the object otherwise.
     */
    public @NonNull MapObjectDto forPlayers(List<MapObjectDto> onMap) {
        if (stairs == null) {
            return this;
        }
        Stairs working = new Stairs(working(StairsWay.UP, onMap), working(StairsWay.DOWN, onMap));
        return new MapObjectDto(id, name, description, imageId, x, y, width, height, rotation, false, revealed,
                blocksVision, round, stackOrder, color, visionLimit, opacity, overheadImageId, locked, light,
                working.goNowhere() ? null : working);
    }

    /** The way without its tag when exactly one other object of the map has a way with the same tag; else null. */
    private Stairs.@Nullable Way working(StairsWay way, List<MapObjectDto> onMap) {
        Stairs.Way mine = stairs == null ? null : stairs.way(way);
        if (mine == null) {
            return null;
        }
        String key = Stairs.key(mine.tag());
        return onMap.stream().filter(o -> !o.id().equals(id) && o.stairs() != null && o.stairs().keys().contains(key))
                .count() == 1 ? new Stairs.Way(null) : null;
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
