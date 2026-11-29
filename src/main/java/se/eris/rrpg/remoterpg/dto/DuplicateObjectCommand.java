package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * GM only: places a copy of an object, hidden from the players. The client may choose the copy's id ({@code copyId}),
 * so it can select the copies at once; null lets the server choose. The original is on the map the command is sent
 * to, or with {@code fromMapId} on another map of the campaign (pasting a copy); the copy goes one square right of and
 * below where the original is, or with {@code x} and {@code y} (both) with its centre there.
 */
public record DuplicateObjectCommand(UUID objectId, UUID copyId, UUID fromMapId, Double x, Double y) {

    public DuplicateObjectCommand(UUID objectId, UUID copyId) {
        this(objectId, copyId, null, null, null);
    }
}
