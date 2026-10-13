package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

/** Persisted fog bitmaps of a map, kept apart from the session row so they are only loaded when needed. */
@Entity
@Table(name = "fog_state")
@Getter
@Setter
@NoArgsConstructor
public class FogState {

    @Id
    private UUID mapId;

    @Column(nullable = false)
    private byte[] visible;

    @Column(nullable = false)
    private byte[] explored;

    /** Ids of the walls the PCs have looked at, as 16-byte values one after another. */
    @Column(nullable = false)
    private byte[] seenWalls;

    /** The PCs' exact fields of vision at the last recalculation, see {@code Sights}. */
    @Column(nullable = false)
    private byte[] sight;

    @Column(nullable = false)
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
