package se.eris.rrpg.remoterpg.domain;

import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

/** The fog bitmaps of a map: what the players see now and have seen. */
@Getter
@Setter
@NoArgsConstructor
public class FogState {

    private UUID mapId;

    private byte[] visible;

    private byte[] explored;

    /** Which parts of which walls the PCs have looked at, see {@code SeenWalls}. */
    private byte[] seenWalls;

    /** The PCs' exact fields of vision at the last recalculation, see {@code Sights}. */
    private byte[] sight;

    /** On a dark map, their fields of vision where it is lit: where they see what is visible. Null or empty otherwise. */
    private byte[] litSight;

    private Instant updatedAt;

    public FogState(UUID mapId, byte[] visible, byte[] explored, byte[] seenWalls, byte[] sight) {
        this.mapId = mapId;
        this.visible = visible;
        this.explored = explored;
        this.seenWalls = seenWalls;
        this.sight = sight;
        this.updatedAt = Instant.now();
    }
}
