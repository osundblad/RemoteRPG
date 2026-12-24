package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.UUID;

/**
 * GM only: makes stairs between two places of a map, the {@code foot} going up and the {@code top} going down, with the
 * same {@code tag}, which nothing on the map has yet. The server keeps what it changed under {@code undoId} (null: does
 * not), to take the stairs away again.
 */
public record MakeStairsCommand(End foot, End top, String tag, @Nullable UUID undoId) {

    /**
     * One end: the object {@code objectId} of the map, or with {@code x} and {@code y} a new object of that id there,
     * one square large, that shows nothing: for stairs drawn on the map's picture.
     */
    public record End(UUID objectId, @Nullable Double x, @Nullable Double y) {
    }
}
