package se.eris.rrpg.remoterpg.domain;

import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

/**
 * A floor on a map: a closed polygon filled with a texture, which repeats at its own size whatever the polygon's. It lies
 * on the map's picture, under everything else, and blocks nothing.
 */
@Getter
@Setter
@NoArgsConstructor
public class MapFloor {

    private UUID id;

    private UUID sessionId;

    private UUID mapId;

    private String name;

    /** The corners, as a flat "x,y,x,y,..." string; the last is joined to the first. */
    private String points;

    /** The texture. */
    private UUID imageId;

    /** How many squares across one repeat of the texture covers. */
    private double tileSquares;

    /** How far the texture is turned, in degrees. */
    private double rotation;

    /** Where a repeat of the texture starts, in map pixels from the map's (0, 0). */
    private double offsetX;

    private double offsetY;

    /** How far in from its edge the floor fades, in squares; 0 for a sharp edge. */
    private double softEdge;

    private double opacity = 1;

    /** Higher is drawn on top. */
    private int stackOrder;

    private Instant createdAt;

    public MapFloor(UUID sessionId, UUID mapId, int stackOrder) {
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
        this.mapId = mapId;
        this.stackOrder = stackOrder;
        this.createdAt = Instant.now();
    }
}
