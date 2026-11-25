package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.Light;

import java.util.UUID;

/**
 * GM only: sets an object's name, picture, size, whether players may move it, whether they can see it, whether it
 * blocks the PCs' view, whether it is round and its color. A round object is {@code width} squares across;
 * {@code height} is then ignored. A null {@code color} or {@code description} (Markdown) keeps the current one. A
 * {@code visionLimit} makes the object darkness, see {@link MapObjectDto}; null makes it an ordinary object. A null
 * {@code opacity} keeps the current one. {@code overheadImageId} is the picture drawn over the tokens, see
 * {@link MapObjectDto}; null for none. {@code locked} locks it in place (see
 * {@link se.eris.rrpg.remoterpg.domain.MapObject#isLocked()}); null keeps the current setting.
 * {@code light} is the light it gives; null for none. Darkness gives none.
 */
public record UpdateObjectCommand(UUID objectId, String name, UUID imageId, double width, double height,
                                  boolean playersCanMove, boolean revealed, boolean blocksVision, boolean round,
                                  String color, String description, Integer visionLimit,
                                  Double opacity, UUID overheadImageId, Boolean locked, Light light) {

    /** Without light. */
    public UpdateObjectCommand(UUID objectId, String name, UUID imageId, double width, double height,
                               boolean playersCanMove, boolean revealed, boolean blocksVision, boolean round,
                               String color, String description, Integer visionLimit, Double opacity,
                               UUID overheadImageId, Boolean locked) {
        this(objectId, name, imageId, width, height, playersCanMove, revealed, blocksVision, round, color, description,
                visionLimit, opacity, overheadImageId, locked, null);
    }
}
