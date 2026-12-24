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

    private Instant updatedAt;

    public FogState(UUID mapId, byte[] visible, byte[] explored, byte[] seenWalls) {
        this.mapId = mapId;
        this.visible = visible;
        this.explored = explored;
        this.seenWalls = seenWalls;
        this.updatedAt = Instant.now();
    }
}
