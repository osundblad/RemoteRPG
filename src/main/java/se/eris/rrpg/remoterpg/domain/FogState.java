package se.eris.rrpg.remoterpg.domain;

import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.jspecify.annotations.Nullable;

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

    /**
     * Those of the visible cells that the PCs see without light, with all of the blocking objects in view; null where
     * that was not worked out.
     */
    private byte @Nullable [] dim;

    /** Which parts of which walls the PCs have looked at, see {@code SeenWalls}. */
    private byte[] seenWalls;

    private Instant updatedAt;

    public FogState(UUID mapId, byte[] visible, byte[] explored, byte @Nullable [] dim, byte[] seenWalls) {
        this.mapId = mapId;
        this.visible = visible;
        this.explored = explored;
        this.dim = dim;
        this.seenWalls = seenWalls;
        this.updatedAt = Instant.now();
    }
}
